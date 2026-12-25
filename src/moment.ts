/** Now, in milliseconds since the app started. Setting the computer's clock does not move it, so what was saved here is never taken for newer than a later reading. */
export const moment = (): number => performance.now();
