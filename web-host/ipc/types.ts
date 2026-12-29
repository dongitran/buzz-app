export type InvokeOptions = Readonly<{
  headers?: Readonly<Record<string, string>>;
}>;

/** One native command. `args` is what `invoke` was given: an object, or raw
 * bytes for upload chunks. */
export type Command = (args: unknown, options: InvokeOptions) => unknown;

export type Commands = Readonly<Record<string, Command>>;
