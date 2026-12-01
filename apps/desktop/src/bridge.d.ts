export {};
declare global {
  interface Window {
    tagclaw: {
      invoke: (
        method: string,
        params?: Record<string, unknown>,
      ) => Promise<any>;
      subscribe: (callback: (event: any) => void) => () => void;
    };
  }
}
