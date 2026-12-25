/** What the exports add to the parts of Electron that figures use. */
declare module 'electron' {
  interface Remote {
    dialog: {
      showSaveDialog(options: {
        defaultPath: string;
        filters: { name: string; extensions: string[] }[];
      }): Promise<{ canceled: boolean; filePath?: string }>;
    };
  }

  interface WebviewTag {
    printToPDF(options: {
      scale: number;
      preferCSSPageSize: boolean;
      printBackground: boolean;
      generateTaggedPDF: boolean;
      generateDocumentOutline: boolean;
    }): Promise<Uint8Array<ArrayBuffer>>;
  }
}

export {};
