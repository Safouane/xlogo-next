---
id: window
part: guide
order: 1
title: The window
---

## The parts of the window

- The **drawing area** on the left is where the turtle draws. Drag on it to choose a part of the drawing for **{{ui:menu.file.capture}}**.
- The **history** on the right shows each command you typed, what it printed, and any errors in red. Click a line to put it back on the command line.
- The **command line** under the history is where you type commands. Press Enter to run them.
- The bar between the drawing and the history can be dragged to give one or the other more room. Programs can move it with {{prim:drawing.setseparation}}.

## The toolbar

From left to right: zoom in and zoom out, cut, copy and paste, then **{{ui:toolbar.play}}**, which runs the main command. At the right are the **{{ui:button.editor}}** button (Alt+E) and the red **{{ui:button.stop}}** button, which stops a running program at once.

To zoom with the mouse, hold Ctrl and turn the wheel over the drawing. Programs can zoom with {{prim:drawing.setzoom}}.

## On the command line

- **Up** and **Down** bring back the commands you typed before.
- **Tab** completes the name you are typing. If several names fit, a list appears: choose one with the arrows and press Enter.
- Command names, your procedures, numbers, words and variables are shown in different colours as you type.

## Animation mode

When a program uses {{prim:drawing.animation}}, the drawing only changes when the program asks with {{prim:drawing.refresh}}. A camera icon appears beside the history while this mode is on; click it to leave the mode.
