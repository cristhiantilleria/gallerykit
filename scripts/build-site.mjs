// Builds site/license.html from LICENSE.md so the sales site always shows the current license.
// Handles the small Markdown subset LICENSE.md uses: headings, paragraphs, ordered and unordered
// lists, tables, **bold** and `code`. Run: node scripts/build-site.mjs
import fs from "node:fs";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>");

function render(md) {
  const lines = md.split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = line.match(/^(#{1,3}) (.*)/);
    if (h) {
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      i++;
      continue;
    }
    if (line.startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const cells = (r) =>
        r
          .slice(1, -1)
          .split("|")
          .map((c) => inline(c.trim()));
      const [head, , ...body] = rows;
      out.push(
        "<table><thead><tr>" +
          cells(head)
            .map((c) => `<th>${c}</th>`)
            .join("") +
          "</tr></thead><tbody>" +
          body
            .map(
              (r) =>
                "<tr>" +
                cells(r)
                  .map((c) => `<td>${c}</td>`)
                  .join("") +
                "</tr>",
            )
            .join("") +
          "</tbody></table>",
      );
      continue;
    }
    const list = line.match(/^(\d+\.|[-*]) /);
    if (list) {
      const tag = /\d/.test(list[1]) ? "ol" : "ul";
      const items = [];
      while (i < lines.length && lines[i].trim()) {
        if (/^(\d+\.|[-*]) /.test(lines[i])) items.push(lines[i].replace(/^(\d+\.|[-*]) /, ""));
        else items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      out.push(`<${tag}>` + items.map((t) => `<li>${inline(t)}</li>`).join("") + `</${tag}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#|\||\d+\. |[-*] )/.test(lines[i]))
      para.push(lines[i++].trim());
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

const page = (title, body) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title} — GalleryKit</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <header class="top"><div class="wrap top-row"><a class="brand" href="./">GalleryKit</a></div></header>
    <main class="wrap narrow doc">
${body}
    </main>
    <footer class="foot"><div class="wrap foot-row"><span>© 2026 GalleryKit</span><nav aria-label="Footer"><a href="license.html">License</a><a href="privacy.html">Privacy</a><a href="mailto:support@gallerykit.pics">Contact</a></nav></div></footer>
  </body>
</html>
`;

fs.writeFileSync(
  "site/license.html",
  page("License", render(fs.readFileSync("LICENSE.md", "utf8"))),
);
console.log("wrote site/license.html");
