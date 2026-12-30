import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { DEFAULT_SETTINGS } from "../../shared/types";
import { costUsd } from "../src/lib/pricing";

const create = vi.hoisted(() => vi.fn());
const recordUsage = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    beta = { messages: { create } };
  },
}));
vi.mock("@aws-sdk/client-secrets-manager", () => ({
  SecretsManagerClient: class {
    send = async () => ({ SecretString: ["sk", "ant", "dummy"].join("-") });
  },
  GetSecretValueCommand: class {},
}));
vi.mock("../src/lib/usage", () => ({ recordUsage }));

import { callStructured, ClaudeOutputError } from "../src/lib/claude";

const usage = { input_tokens: 10, output_tokens: 5 };
const reply = (stop_reason: string, ...texts: string[]) => ({
  model: "claude-opus-5-6",
  stop_reason,
  usage,
  content: texts.map((text) => ({ type: "text", text })),
});
const call = () =>
  callStructured({ model: "claude-opus-5-6", effort: "medium", system: "s", user: "u", schema: z.object({ a: z.number() }), purpose: "test" });

beforeEach(() => {
  create.mockReset();
  recordUsage.mockReset().mockResolvedValue(0.01);
});

describe("AI の応答の読み取り", () => {
  it("[GEN-02] 決まった形の応答を読み取る", async () => {
    create.mockResolvedValue(reply("end_turn", '{"a":1}'));
    await expect(call()).resolves.toEqual({ data: { a: 1 }, usd: 0.01 });
  });

  it.each([
    ["形に合わずに止まった", reply("schema_enforcement_failed", '{"a":')],
    ["形に合わずに止まった（JSON としては読める）", reply("schema_enforcement_failed", '{"a":1}')],
    ["断られた", reply("refusal")],
    ["長すぎて切れた", reply("max_tokens", '{"a":')],
    ["JSON が壊れている", reply("end_turn", '{"a":')],
  ])("[COST-01] 失敗した応答も、費用を記録してからエラーにする: %s", async (_name, res) => {
    create.mockResolvedValue(res);
    await expect(call()).rejects.toBeInstanceOf(ClaudeOutputError);
    expect(recordUsage).toHaveBeenCalledOnce();
  });
});

describe("モデルの料金", () => {
  it("[COST-01] 初期値のモデルを、一覧にないモデル用の高い単価ではなく実際の料金で数える", () => {
    for (const m of [DEFAULT_SETTINGS.generationModel, DEFAULT_SETTINGS.verificationModel]) {
      expect(costUsd(m, { input_tokens: 1_000_000, output_tokens: 1_000_000 }), m).toBe(24);
    }
  });
});
