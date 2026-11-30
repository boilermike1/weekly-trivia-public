// Claude Haiku helper: one structured (JSON schema) call, with its cost in dollars.
import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-haiku-5-5";
// Haiku 5.5 list prices, $ per token. Update these if the price changes.
const IN_RATE = 0.10 / 1e6;
const OUT_RATE = 0.50 / 1e6;

function client(env) {
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 45_000 });
}

function cost(usage) {
  return (usage?.input_tokens || 0) * IN_RATE + (usage?.output_tokens || 0) * OUT_RATE;
}

// Returns { result, cost } where result matches the schema, or result = null on a refusal.
export async function structured(env, system, content, schema, maxTokens) {
  const response = await client(env).messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content }],
    output_config: { effort: "low", format: { type: "json_schema", schema } },
  });
  const spent = cost(response.usage);
  if (response.stop_reason === "refusal") return { result: null, cost: spent };
  const text = response.content.find((b) => b.type === "text")?.text;
  if (!text) throw new Error(`Claude returned no text (stop_reason ${response.stop_reason})`);
  return { result: JSON.parse(text), cost: spent };
}
