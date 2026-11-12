---
id: colours
part: start
order: 5
title: Colours and the pen
---

## Pen colour

{{prim:drawing.setpencolor}} chooses the colour of the turtle's pen. You can give it a colour name:

```logo
setpencolor red
repeat 4 [forward 100 right 90]
```

There are 17 colour names, such as {{prim:color.blue}}, {{prim:color.green}}, {{prim:color.orange}} and {{prim:color.purple}}. You can also give a list of three numbers from 0 to 255 for the red, green and blue light in the colour:

```logo
setpencolor [0 128 255]
```

## Screen colour

{{prim:drawing.setscreencolor}} colours the whole background of the drawing:

```logo
setscreencolor [255 240 200]
```

## Pen width

{{prim:drawing.setpenwidth}} makes the lines thicker:

```logo
setpenwidth 6
forward 100
```

## Moving without drawing

Lift the pen with {{prim:drawing.penup}} to move without drawing, and put it down again with {{prim:drawing.pendown}}:

```logo
penup forward 50 pendown forward 50
```

{{prim:drawing.hideturtle}} hides the turtle so you can see your drawing better, and {{prim:drawing.showturtle}} shows it again.

## Filling a shape

{{prim:drawing.fill}} pours the pen colour into the closed shape around the turtle, like a paint pot. Draw a shape, move the turtle inside it with the pen up, then fill:

```logo
clearscreen
repeat 4 [forward 100 right 90]
penup right 45 forward 20 pendown
setpencolor yellow
fill
```

## Writing on the drawing

{{prim:turtle.label}} writes text where the turtle is:

```logo
label [Hello!]
```
