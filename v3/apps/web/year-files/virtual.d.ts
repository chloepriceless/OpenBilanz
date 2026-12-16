declare module 'virtual:year-files' {
  export function mount(
    root: unknown,
    store: unknown,
    exit: () => void,
    signal: AbortSignal,
    version: string,
    initial: string
  ): Promise<void>
}
