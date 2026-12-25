import { getCurrentWindow } from "@tauri-apps/api/window";

export const inApp = (): boolean => "__TAURI_INTERNALS__" in window;

/** The window's own controls: the title bar draws them, the host has no frame. */
export const windowControls = {
  minimize: (): void => void getCurrentWindow().minimize(),
  toggleMaximize: (): void => void getCurrentWindow().toggleMaximize(),
  close: (): void => void getCurrentWindow().close(),
  isMaximized: (): Promise<boolean> => getCurrentWindow().isMaximized(),
  isMinimized: (): Promise<boolean> => getCurrentWindow().isMinimized(),
  onResized: (listener: () => void): void => void getCurrentWindow().onResized(listener),
  /** Runs before the window closes, however it is closed; the window stays open when it gives false. */
  beforeClose: (ready: () => Promise<boolean>): void =>
    void getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await ready())) event.preventDefault();
    }),
};
