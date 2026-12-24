// Stands in for the Claude API in browser tests. Start the app with ANTHROPIC_BASE_URL pointing here.
import { createServer } from "node:http";

const requirement = {
  account: "Example Account",
  course: "Kafka Streams",
  topics: ["Topics and partitions", "Stream processing"],
  trainer_profile: "8 years with Kafka",
  start_date: null,
  end_date: null,
  dates_text: "mid January",
  duration: "5 days",
  mode: null,
  location: null,
  participants: 20,
  lab_requirements: null,
  additional_instructions: null,
};
const NO_FILTER = {
  course: [],
  account: [],
  vendor: [],
  trainer: [],
  category: [],
  status: [],
  year: null,
  month: null,
  upcoming: false,
  feedback_missing: false,
  workbook: null,
  group_by: null,
};
/** Looks up first, then answers from what came back. "invent" makes it add a figure of its own. */
function assistant(body) {
  const question = body.split("<question>").pop();
  if (!body.includes("<lookup_results>")) {
    const lookup = question.includes("hourly rate") ? "quotations" : "report_totals";
    return {
      lookups: [{ ...NO_FILTER, lookup, year: lookup === "quotations" ? null : 2026 }],
      answer: null,
    };
  }
  if (question.includes("invent")) return { lookups: [], answer: "There were 987654 trainings." };
  if (body.includes("refused. This person"))
    return { lookups: [], answer: "You do not have access to vendor rates and costs." };
  const total = body.match(/All of 2026 \| (\d+)/)?.[1];
  return { lookups: [], answer: `The year 2026 has ${total} trainings.` };
}
createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const authorized = req.headers.authorization === "Bearer test-key-1234";
  const answer = body.includes("connection test")
    ? { ok: true }
    : body.includes("participant_comments")
      ? { comments: ["The labs were useful.", "More time for questions would help."] }
      : body.includes("the assistant inside CTaDel NEXUS")
        ? assistant(body)
        : requirement;
  res.writeHead(authorized ? 200 : 401, { "content-type": "application/json" });
  res.end(
    JSON.stringify(
      authorized
        ? {
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "claude-opus-5-6",
            stop_reason: "end_turn",
            stop_sequence: null,
            content: [{ type: "text", text: JSON.stringify(answer) }],
            usage: { input_tokens: 1, output_tokens: 1 },
          }
        : { type: "error", error: { type: "authentication_error", message: "invalid key" } },
    ),
  );
}).listen(9100, "127.0.0.1");
