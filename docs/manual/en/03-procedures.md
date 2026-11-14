---
id: procedures
part: start
order: 3
title: Making your own commands
---

## A new word for the turtle

A **procedure** is a command you make yourself. You give it a name and you tell the turtle what it means. Open the editor with the **{{ui:button.editor}}** button, or Alt+E, and type:

```logo
to square
  repeat 4 [forward 100 right 90]
end
```

A procedure starts with {{word:to}}, then its name, and finishes with {{word:end}}. Click **{{ui:editor.save}}** (Alt+Q). Now the turtle knows a new word:

```logo
square
```

## Giving it an input

A square that is always 100 steps is not very useful. Give the procedure an **input**: a name that starts with a colon.

```logo
to square :side
  repeat 4 [forward :side right 90]
end
```

Now you choose the size each time:

```logo
square 50
square 120
```

## Procedures that use procedures

Once square exists, other procedures can use it, just as they use {{prim:turtle.forward}}:

```logo
to flower
  repeat 12 [square 80 right 30]
end
```

## Changing and deleting

To change a procedure, open the editor again: it shows all your procedures. Change the text and save.

Removing a procedure's text in the editor does **not** delete the procedure. To delete it, use the **{{ui:menu.tools.procedureEraser}}** in the Tools menu, or {{prim:workspace.eraseprocedure}}:

```logo
eraseprocedure "flower
```

**Tip:** a procedure cannot have the name of a built-in command. If you try, the editor stays open and tells you why.
