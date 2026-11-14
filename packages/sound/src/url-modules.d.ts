// SPDX-License-Identifier: Apache-2.0
/** Vite turns `?url` imports into the URL of the file in the built application. */
declare module '*?url' {
  const url: string;
  export default url;
}
