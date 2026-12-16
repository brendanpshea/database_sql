-- Course-wide conventions for lectures, applied in both formats.
--
--   ::: {.answer}    slides: revealed on click.   reading: a "Show answer" toggle.
--   ::: {.glossary}  slides: each definition revealed on click, for self-testing.
--   ::: {.more}      slides: left out.            reading: shown, for depth and detail.
--   ::: {.steps}     a worked example as a table, one row per step.
--                    slides: the header shows, then each row on click.  reading: all shown.
--   ::: {.sql db="movies"}   a SQL runner (theme/sql/runner.js), the same in both formats:
--                    an editable query that runs real PostgreSQL in the browser.
--   ## Title {.reading-only}   a slide left out of the slides and kept in the reading: a
--                    question with one right answer, which the first student to speak
--                    would answer for the whole room (docs/questions.md).
--   ::: {.practice problem="count-nulls"}   a question with the student's own numbers
--                    (theme/practice/practice.js), the same in both formats.
--   ::: {.notes}     not used: slides carry themselves. Warns, so the text isn't lost.
--   . . .            slides: a pause.             reading: removed (it would print as dots).
--   A. B. C. lists   wrapped in .upper-alpha so the letters stay capitals (browsers
--                    match the type attribute without regard to case).
--   images           warn at render time when an image has no fig-alt (alt text);
--                    use fig-alt="" for a purely decorative image.

local function is_slides()
  return quarto.doc.is_format("revealjs")
end

local function fragment(blocks)
  return pandoc.Div(blocks, pandoc.Attr("", { "fragment" }))
end

function Div(div)
  if div.classes:includes("answer") then
    if is_slides() then
      div.classes:insert("fragment")
      return div
    end
    return {
      pandoc.RawBlock("html", '<details class="answer"><summary>Show answer</summary>'),
      div,
      pandoc.RawBlock("html", "</details>"),
    }
  end

  if div.classes:includes("glossary") and is_slides() then
    return div:walk {
      DefinitionList = function(list)
        for _, item in ipairs(list.content) do
          local definitions = item[2]
          for i, definition in ipairs(definitions) do
            definitions[i] = { fragment(definition) }
          end
        end
        return list
      end,
    }
  end

  if div.classes:includes("steps") and is_slides() then
    return div:walk {
      Table = function(tbl)
        for _, body in ipairs(tbl.bodies) do
          for _, row in ipairs(body.body) do
            row.attr.classes:insert("fragment")
          end
        end
        return tbl
      end,
    }
  end

  if div.classes:includes("sql") then
    -- A SQL runner (theme/sql/runner.js). The first code block is the query the box starts
    -- with; a code block marked .solution makes it an exercise with a Check button.
    -- data-root is the path from this page back to the project root, where the engine
    -- (vendor/pglite) and the databases (data/<db>/<db>.sql) are.
    quarto.doc.add_html_dependency({
      name = "course-sql-runner",
      version = "1.0.0",
      scripts = { { path = "../theme/sql/runner.js", afterBody = true } },
      stylesheets = { "../theme/sql/runner.css" },
    })
    local function escape(text)
      return (text:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"):gsub('"', "&quot;"))
    end
    local start, solutions, setup = "", {}, nil
    for _, block in ipairs(div.content) do
      if block.t == "CodeBlock" then
        if block.classes:includes("solution") then
          table.insert(solutions, { text = block.text, task = block.attributes.task })
        elseif block.classes:includes("setup") then setup = block.text
        else start = block.text end
      end
    end
    if not div.attributes.db then
      quarto.log.warning('A ::: {.sql} block has no db="..." attribute, so it has no database to run against.')
    end
    local input = quarto.doc.input_file or ""
    local in_lectures = (input:match("[/\\]lectures[/\\][^/\\]+$") or input:match("[/\\]console[/\\][^/\\]+$")) ~= nil
    local data = { string.format(' data-root="%s"', in_lectures and "../" or "") }
    for key, value in pairs(div.attributes) do
      table.insert(data, string.format(' data-%s="%s"', key, escape(value)))
    end
    table.sort(data)
    local html = '<div class="sql-runner"' .. table.concat(data) .. '>'
      .. '<pre class="sql-start">' .. escape(start) .. '</pre>'
    if setup then
      html = html .. '<pre class="sql-setup" hidden>' .. escape(setup) .. '</pre>'
    end
    -- Usually one solution. Several, each with task="...", make a box of practice questions.
    for _, solution in ipairs(solutions) do
      html = html .. '<pre class="sql-solution" hidden'
        .. (solution.task and (' data-task="' .. escape(solution.task) .. '"') or "")
        .. '>' .. escape(solution.text) .. '</pre>'
    end
    return pandoc.RawBlock("html", html .. '</div>')
  end

  if div.classes:includes("practice") then
    -- A question with the student's own numbers (theme/practice/practice.js).
    quarto.doc.add_html_dependency({
      name = "course-practice",
      version = "1.0.0",
      scripts = { { path = "../theme/practice/practice.js", afterBody = true } },
      stylesheets = { "../theme/practice/practice.css" },
    })
    return pandoc.RawBlock("html", string.format('<div class="practice-box" data-problem="%s"></div>',
      (div.attributes.problem or ""):gsub('"', "&quot;")))
  end

  if div.classes:includes("console") then
    -- One panel of the practice console (theme/console/console.js), which is built on the
    -- SQL runner. Attributes pass through as data-*: panel="roles" (role, tables, try) or
    -- panel="monitoring" (scenario, metrics, log, diagnose).
    quarto.doc.add_html_dependency({
      name = "course-sql-runner",
      version = "1.0.0",
      scripts = { { path = "../theme/sql/runner.js", afterBody = true } },
      stylesheets = { "../theme/sql/runner.css" },
    })
    quarto.doc.add_html_dependency({
      name = "course-console",
      version = "1.0.0",
      scripts = { { path = "../theme/console/console.js", afterBody = true } },
      stylesheets = { "../theme/console/console.css" },
    })
    local input = quarto.doc.input_file or ""
    local nested = input:match("[/\\]lectures[/\\][^/\\]+$") or input:match("[/\\]console[/\\][^/\\]+$")
    local data = { string.format(' data-root="%s"', nested and "../" or "") }
    for key, value in pairs(div.attributes) do
      local escaped = value:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"):gsub('"', "&quot;")
      table.insert(data, string.format(' data-%s="%s"', key, escaped))
    end
    table.sort(data)
    return pandoc.RawBlock("html", '<div class="db-console"' .. table.concat(data) .. '></div>')
  end

  if div.classes:includes("more") and is_slides() then
    return {}
  end

  if div.classes:includes("notes") then
    quarto.log.warning("Speaker notes aren't used in this course, so students never see " ..
      "them. Put the text on the slide, or in a ::: {.more} block for the reading version.")
  end
end

-- Drop every {.reading-only} slide from the slides: its heading and all that follows, up
-- to the next slide or section heading.
function Pandoc(doc)
  if not is_slides() then
    return nil
  end
  local kept, skipping = {}, false
  for _, block in ipairs(doc.blocks) do
    if block.t == "Header" and block.level <= 2 then
      skipping = block.classes:includes("reading-only")
    end
    if not skipping then
      table.insert(kept, block)
    end
  end
  doc.blocks = kept
  return doc
end

function Para(para)
  if not is_slides() and pandoc.utils.stringify(para) == ". . ." then
    return {}
  end
end

function OrderedList(list)
  if list.style == "UpperAlpha" then
    return pandoc.Div({ list }, pandoc.Attr("", { "upper-alpha" }))
  end
end

function Image(image)
  if image.attributes["fig-alt"] == nil then
    quarto.log.warning("Image has no fig-alt (alt text): " .. image.src ..
      '. Describe what it shows, or use fig-alt="" if it is purely decorative.')
  end
end
