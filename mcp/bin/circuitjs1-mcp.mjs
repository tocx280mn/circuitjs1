#!/usr/bin/env node
import { register } from "tsx/esm/api";
register();
const { startStdioServer } = await import("../src/server.ts");
await startStdioServer();
