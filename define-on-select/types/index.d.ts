export type Definition = { term: string; text: string; isLoading: boolean }

declare module 'claude-code' {
  interface PluginState {
    'define-on-select': { isOn: boolean; current: Shaped<Definition | null> }
  }
}
