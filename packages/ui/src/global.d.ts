// SPDX-License-Identifier: Apache-2.0
import type { HostApi } from '@xlogo-next/host-api';

declare global {
  interface Window {
    readonly xlogoHost: HostApi;
  }
  interface Performance {
    readonly memory?: { readonly jsHeapSizeLimit: number };
  }
}
