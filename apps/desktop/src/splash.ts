// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { BaseWindow, ImageView, nativeImage, nativeTheme } from 'electron';

const WIDTH = 420;
const HEIGHT = 260;

/**
 * A splash drawn by the main process from a bundled image. Unlike the main
 * window, it does not wait for a renderer process to start and load a page.
 */
export class NativeSplash {
  private constructor(
    private window: BaseWindow | undefined,
    readonly shownAt: number,
  ) {}

  /** Returns undefined if the splash cannot be shown, so startup carries on without it. */
  static show(): NativeSplash | undefined {
    try {
      // splash@2x.png beside it is picked up automatically on scaled displays.
      const image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'splash.png'));
      if (image.isEmpty()) return undefined;
      // Keep the splash window light until the main window applies the user's theme,
      // so Windows does not flash an empty dark frame behind the light splash card.
      nativeTheme.themeSource = 'light';
      const window = new BaseWindow({
        width: WIDTH,
        height: HEIGHT,
        frame: false,
        resizable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        center: true,
        show: false,
        title: 'XLogo-Next',
        backgroundColor: '#f6f7f9',
      });
      const view = new ImageView();
      // Without this the view is dark until the image is drawn.
      view.setBackgroundColor('#f6f7f9');
      view.setImage(image);
      window.setContentView(view);
      window.show();
      return new NativeSplash(window, Date.now());
    } catch {
      return undefined;
    }
  }

  close(): void {
    if (this.window && !this.window.isDestroyed()) this.window.close();
    this.window = undefined;
  }
}
