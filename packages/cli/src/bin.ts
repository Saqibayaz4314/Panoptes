#!/usr/bin/env node
import { main } from "./main.js";
import { CliError } from "./config.js";
import { fatal } from "./output.js";

process.stdout.on("error", error => {
  if ((error as NodeJS.ErrnoException).code === "EPIPE") process.exit(0);
  process.exitCode = 1;
});

main().catch((error: unknown) => {
  const known = error instanceof CliError;
  fatal(known ? error.message : "Unexpected error; check local configuration and filesystem permissions.", known ? error.exitCode : 1);
});
