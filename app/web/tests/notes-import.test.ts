import { describe, expect, it } from "vitest";
import { importMarkdown } from "../src/lib/notes-api";

describe("importMarkdown", () => {
  it("keeps a file that already has note frontmatter exactly as written", () => {
    const raw =
      "---\nslug: pools\nname: Pools near me\ntype: place\narea: 01-health\n---\n## Facts\n- One (src: self, 2026-11-29)\n";
    const out = importMarkdown(raw, "pools.md");
    expect(out.slug).toBe("pools");
    expect(out.title).toBe("Pools near me");
    expect(out.text).toBe(raw);
  });

  it("wraps plain Markdown in the note template: heading as title, first paragraph as description", () => {
    const raw =
      "﻿# Swim lessons\r\n\r\nMy friend offered to teach me.\r\n\r\n- Saturdays at 10\r\n";
    const out = importMarkdown(raw, "swim.md", "20-swimming");
    expect(out.title).toBe("Swim lessons");
    expect(out.slug).toMatch(/^note-/);
    expect(out.text).toContain('name: "Swim lessons"');
    expect(out.text).toContain('area: "20-swimming"');
    expect(out.text).toContain('description: "My friend offered to teach me."');
    expect(out.text).toContain("## Summary");
    expect(out.text).toContain("- Saturdays at 10");
    expect(out.text).not.toContain("\r");
  });

  it("falls back to the file name for a title", () => {
    expect(importMarkdown("Just some text.", "my-thesis_ideas.md").title).toBe(
      "my thesis ideas",
    );
  });
});
