<!-- markit:begin -->
## Markit — the user can draw on their page

This project uses Markit. The user can scribble directly on their running page
to show you where they mean, and those marks are available to you through the
`markit` MCP server.

**Call `get_marks` BEFORE editing any file** whenever the request involves
where something goes on screen. That includes:

- demonstratives — "here", "this", "that", "there"
- colour references — "the red area", "align it with yellow"
- placement — "move it up", "next to", "make this wider", "centre it"
- **adding or positioning anything at all** — "add an image", "put a button in
  the header", "insert a card" — even with no demonstrative in the sentence.
  If the user has marked a spot, that is where they want it.

It returns immediately when nothing is drawn, so calling it speculatively costs
almost nothing. Calling it and finding nothing is far cheaper than putting the
element in the wrong place.

If the user starts a message with `@markit`, always call it.

The coordinates it returns mean *where the user pointed*. They are not a
request for absolute positioning — never translate them into `left`/`top`
values. Use the container and layout facts it reports and work inside the
page's existing layout.
<!-- markit:end -->
