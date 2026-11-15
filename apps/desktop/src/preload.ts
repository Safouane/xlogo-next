// SPDX-License-Identifier: Apache-2.0
import { contextBridge, ipcRenderer } from 'electron';
import type { BenchmarkRequest, ChatLine, HostApi, MenuDescription, Settings, ViewerOptions, ViewerReport, ViewerScene } from '@xlogo-next/host-api';

const api: HostApi = {
  mark: (name, detail) => ipcRenderer.send('startup:mark', name, detail),
  open3d: (options?: ViewerOptions) => ipcRenderer.invoke('viewer:open', options),
  close3d: () => ipcRenderer.invoke('viewer:close'),
  viewerOptions: () => ipcRenderer.invoke('viewer:options'),
  viewerReport: (report: ViewerReport) => ipcRenderer.send('viewer:report', report),
  onViewerScene: (handler: (scene: ViewerScene) => void) => {
    ipcRenderer.on('viewer:scene', (_event, scene: ViewerScene) => handler(scene));
  },
  onBenchmarkStart: (handler: (request: BenchmarkRequest) => void) => {
    ipcRenderer.on('benchmark:start', (_event, request: BenchmarkRequest) => handler(request));
  },
  memorySection: (label) => ipcRenderer.invoke('benchmark:section', label),
  benchmarkDone: (scenarios) => ipcRenderer.send('benchmark:done', scenarios),
  benchmarkFailed: (message) => ipcRenderer.send('benchmark:failed', message),
  files: (request) => ipcRenderer.invoke('files:request', request),
  net: (request) => ipcRenderer.invoke('net:request', request),
  chatLines: () => ipcRenderer.invoke('chat:lines'),
  onChatLine: (handler: (line: ChatLine) => void) => {
    ipcRenderer.on('chat:line', (_event, line: ChatLine) => handler(line));
  },
  startup: () => ipcRenderer.invoke('settings:startup'),
  updateSettings: (change: Partial<Settings>) => ipcRenderer.invoke('settings:update', change),
  onSettingsChanged: (handler: (settings: Settings) => void) => {
    ipcRenderer.on('settings:changed', (_event, settings: Settings) => handler(settings));
  },
  setMenu: (menu: MenuDescription) => ipcRenderer.send('menu:set', menu),
  editCommand: (command) => ipcRenderer.send('edit:command', command),
  openProgram: (title, filters) => ipcRenderer.invoke('program:open', title, filters),
  readProgram: (location) => ipcRenderer.invoke('program:read', location),
  choosePrograms: (title, filters) => ipcRenderer.invoke('program:choose', title, filters),
  chooseSavePath: (title, filters, defaultName) => ipcRenderer.invoke('file:chooseSave', title, filters, defaultName),
  writeFile: (path, data) => ipcRenderer.invoke('file:write', path, data),
  copyImage: (png) => ipcRenderer.send('clipboard:image', png),
  quit: () => ipcRenderer.send('app:quit'),
  importOldSettings: () => ipcRenderer.invoke('settings:importOld'),
  chooseBorderImage: (title, filters) => ipcRenderer.invoke('border:choose', title, filters),
  borderImage: () => ipcRenderer.invoke('border:read'),
  onOpenFiles: (handler) => {
    ipcRenderer.on('files:open', (_event, files: string[], runMain: boolean) => handler(files, runMain));
  },
  onMenu: (handler: (id: string) => void) => {
    ipcRenderer.on('menu:action', (_event, id: string) => handler(id));
  },
};

contextBridge.exposeInMainWorld('xlogoHost', api);
