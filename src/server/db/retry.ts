import { isDatabaseOutageError, opsErrorCodes } from "~/server/opsError";

/** Only for idempotent reads outside a transaction: a lost session cannot resume one. */
export async function retryRead<T>(read: () => Promise<T>): Promise<T> {
  const delays = [250, 1000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (err) {
      const delay = delays[attempt];
      if (delay === undefined || !isDatabaseOutageError(err)) throw err;
      console.warn(`[db] read retry ${attempt + 1}`, opsErrorCodes(err).code);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
