import type { CustomHeaderControlsEntry } from 'src/api/api.types';
import { error } from 'src/utils/logging';

export class HeaderControlsRuntime {
  private static _headerControls: RegisteredCustomHeaderControlsEntry[] = [];

  static registerHeaderControls(
    controls: RegisteredCustomHeaderControlsEntry[]
  ) {
    // Core calls visible() while building the frame, outside the hook handler.
    // Keep the sheet as its receiver and leave other Tidy providers' controls intact.
    for (const control of controls) {
      const { visible } = control;
      if (typeof visible !== 'function') {
        this._headerControls.push(control);
        continue;
      }
      this._headerControls.push({
        ...control,
        visible() {
          try {
            return visible.call(this);
          } catch (e) {
            error('Failed to check custom sheet header control', false, { error: e, control });
            return false;
          }
        },
      });
    }
  }

  static getHeaderControls(params: GetHeaderControlsParams) {
    return this._headerControls.filter(
      (c) =>
        (!c.documentTypes || c.documentTypes.includes(params.documentType)) &&
        (!c.supportedDocuments ||
          c.supportedDocuments.includes(params.documentName))
    );
  }
}

type SupportedDocument = 'Item' | 'Actor' | string;

/**
 * Not specifying supported documents or types means to skip filtering and include in all applications.
 */
type RegisteredCustomHeaderControlsEntry = CustomHeaderControlsEntry & {
  supportedDocuments?: SupportedDocument[];
  documentTypes?: string[];
};

type GetHeaderControlsParams = {
  documentName: string;
  documentType: string;
};
