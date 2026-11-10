// SPDX-License-Identifier: Apache-2.0
import { contextBridge, ipcRenderer } from 'electron';
import type { BenchmarkRequest, HostApi, ViewerOptions, ViewerReport } from '@xlogo-next/host-api';

const api: HostApi = {
  mark: (name, detail) => ipcRenderer.send('startup:mark', name, detail),
  open3d: (options?: ViewerOptions) => ipcRenderer.invoke('viewer:open', options),
  close3d: () => ipcRenderer.invoke('viewer:close'),
  viewerOptions: () => ipcRenderer.invoke('viewer:options'),
  viewerReport: (report: ViewerReport) => ipcRenderer.send('viewer:report', report),
  onBenchmarkStart: (handler: (request: BenchmarkRequest) => void) => {
    ipcRenderer.on('benchmark:start', (_event, request: BenchmarkRequest) => handler(request));
  },
  memorySection: (label) => ipcRenderer.invoke('benchmark:section', label),
  benchmarkDone: (scenarios) => ipcRenderer.send('benchmark:done', scenarios),
  benchmarkFailed: (message) => ipcRenderer.send('benchmark:failed', message),
  files: (request) => ipcRenderer.invoke('files:request', request),
};

contextBridge.exposeInMainWorld('xlogoHost', api);
