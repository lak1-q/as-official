// Compatibility entry for the PLC IDE browser acceptance suite.
process.env.E2E_URL ??= "http://localhost:8080";
await import("./plc-ide.mjs");
