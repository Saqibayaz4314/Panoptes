import { createInterface, emitKeypressEvents } from "node:readline";
import { CliError } from "./config.js";
import { keyText } from "./output.js";

export async function prompt(label: string, hidden = false): Promise<string> {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new CliError("This command needs an interactive terminal. Run it directly in your terminal.", 6);
  if (!hidden) {
    const reader = createInterface({ input: process.stdin, output: process.stderr });
    return new Promise((resolve, reject) => {
      reader.once("SIGINT", () => { reader.close(); reject(new CliError("Cancelled.", 130)); });
      reader.question(`${keyText(label)}: `, answer => { reader.close(); resolve(answer.trim()); });
    });
  }
  process.stderr.write(`${keyText(label)}: `);
  emitKeypressEvents(process.stdin);
  const wasRaw = process.stdin.isRaw;
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = () => {
      process.stdin.removeListener("keypress", onKey);
      process.stdin.setRawMode(Boolean(wasRaw));
      process.stdin.pause();
      process.stderr.write("\n");
    };
    const onKey = (text: string | undefined, key: { name?: string; ctrl?: boolean; meta?: boolean }) => {
      if (key.ctrl && (key.name === "c" || key.name === "d")) {
        finish(); reject(new CliError("Cancelled.", 130));
      } else if (key.name === "return" || key.name === "enter") {
        finish(); resolve(value);
      } else if (key.name === "backspace") value = [...value].slice(0, -1).join("");
      else if (text && !key.ctrl && !key.meta && !/[\x00-\x1f\x7f]/.test(text)) value += text;
    };
    process.stdin.on("keypress", onKey);
  });
}

export async function confirm(label: string, yes: boolean, noninteractive: boolean): Promise<void> {
  if (yes) return;
  if (noninteractive || !process.stdin.isTTY) throw new CliError("Action requires confirmation. Review the command and add --yes to proceed.", 6);
  if ((await prompt(`${label}\nContinue? [y/N]`)).toLowerCase() !== "y") throw new CliError("Cancelled; no change requested.", 130);
}
