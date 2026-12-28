/// <reference types="vite/client" />
declare module "virtual:runner" {
  const source: string;
  export default source;
}
/** Module supplied to exercise apps by the runner: a fake network delay. */
declare module "sim" {
  export function wait(): Promise<void>;
}
