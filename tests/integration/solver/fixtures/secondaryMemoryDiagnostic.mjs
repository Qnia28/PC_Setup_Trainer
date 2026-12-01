export function installMemoryTrace(engine) {
  if (engine !== "threshold") throw new Error("Unexpected diagnostic engine");
  const events = new Set();
  globalThis.__secondaryMemoryTrace = event => events.add(event);
  return {
    close() {
      delete globalThis.__secondaryMemoryTrace;
      if (!events.has("worker-payload-ready") || !events.has("threshold-native-return")) {
        throw new Error("Secondary diagnostic import did not observe the complete solve");
      }
    },
  };
}
