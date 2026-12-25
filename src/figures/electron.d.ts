/** The few parts of Electron that figures use. Obsidian supplies the module at run time. */
declare module 'electron' {
  interface NodeModules {
    'node:os': typeof import('node:os');
    'node:timers': typeof import('node:timers');
    'node:vm': typeof import('node:vm');
  }

  export interface Remote {
    app: {
      getAppMetrics(): {
        pid: number;
        type: string;
        memory: { workingSetSize: number; privateBytes?: number };
        cpu: { cumulativeCPUUsage?: number };
      }[];
      commandLine: {
        appendSwitch(name: string, value: string): void;
        getSwitchValue(name: string): string;
      };
    };
    session: {
      fromPartition(name: string): {
        setPermissionRequestHandler(
          handler: (contents: WebContents, permission: string, answer: (allowed: boolean) => void) => void,
        ): void;
        setPermissionCheckHandler(handler: () => boolean): void;
        setProxy(config: { proxyRules: string; proxyBypassRules: string }): Promise<void>;
      };
    };
    webContents: { fromId(id: number): WebContents };
    getCurrentWebContents(): WebContents;
    require<Name extends keyof NodeModules>(module: Name): NodeModules[Name];
  }
  export const remote: Remote;

  export interface WebContents {
    on(name: string, listener: () => void): void;
    removeListener(name: string, listener: () => void): void;
    mainFrame: { frames: { osProcessId: number }[] };
    getOSProcessId(): number;
    removeAllListeners(event: string): void;
    setWebRTCIPHandlingPolicy(policy: 'disable_non_proxied_udp'): void;
  }

  export interface WebviewTag extends HTMLElement {
    executeJavaScript(code: string): Promise<unknown>;
    getWebContentsId(): number;
  }
}

interface HTMLElementTagNameMap {
  webview: import('electron').WebviewTag;
}
