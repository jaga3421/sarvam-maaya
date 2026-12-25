import { after } from "next/server";
import { describe } from "./http";

/**
 * Does work once the reply is on its way. The route needs a `maxDuration` that covers it. It is best effort, so
 * nothing may depend on it alone. Writes one log line. The result must be safe to log: counts and states, no data.
 */
export function runAfter(name: string, work: () => Promise<object>): void {
  after(async () => {
    const startedAt = performance.now();
    const spent = () => Math.round(performance.now() - startedAt);
    try {
      const result = await work();
      console.info(JSON.stringify({ after: name, ms: spent(), ...result }));
    } catch (error) {
      console.error(JSON.stringify({ after: name, ms: spent(), ...describe(error) }));
    }
  });
}
