-- Copyright (c) 2026 Aulenor LLC. All rights reserved.
-- Zero-dependency Neovim Cite-While-You-Write plugin for Scientifica (`scientifica serve` on 127.0.0.1:23119).
-- Setup: require("scientifica").setup()

local M = {}

M.config = {
  base_url = "http://127.0.0.1:23119",
}

local function http_get(path, cb)
  vim.system({ "curl", "-fsS", M.config.base_url .. path }, { text = true }, function(res)
    vim.schedule(function()
      if res.code ~= 0 then
        cb(nil, "Scientifica bridge offline (start with: scientifica serve)")
      else
        cb(res.stdout, nil)
      end
    end)
  end)
end

local function format_citation(item, ft)
  if ft == "typst" then
    return item.typst or ("@" .. item.citekey)
  elseif ft == "markdown" or ft == "quarto" or ft == "rmd" then
    return item.quarto or ("[@" .. item.citekey .. "]")
  else
    return item.latex or ("\\cite{" .. item.citekey .. "}")
  end
end

function M.insert_citation()
  http_get("/api/search?q=&limit=100", function(body, err)
    if err then
      vim.notify(err, vim.log.levels.ERROR)
      return
    end
    local ok, parsed = pcall(vim.json.decode, body)
    if not ok or type(parsed) ~= "table" or type(parsed.items) ~= "table" then
      vim.notify("Invalid response from Scientifica bridge.", vim.log.levels.ERROR)
      return
    end
    local ft = vim.bo.filetype
    vim.ui.select(parsed.items, {
      prompt = "Scientifica Cite:",
      format_item = function(item)
        return string.format("@%s (%s) — %s", item.citekey or "?", tostring(item.year or ""), item.title or "")
      end,
    }, function(choice)
      if not choice then return end
      local snippet = format_citation(choice, ft)
      vim.api.nvim_put({ snippet }, "c", true, true)
    end)
  end)
end

function M.refresh_bib(target_path)
  local out = target_path and target_path ~= "" and target_path or "references.bib"
  http_get("/api/library.bib", function(body, err)
    if err then
      vim.notify(err, vim.log.levels.ERROR)
      return
    end
    local f = io.open(out, "w")
    if not f then
      vim.notify("Unable to write " .. out, vim.log.levels.ERROR)
      return
    end
    f:write(body)
    f:close()
    vim.notify("Scientifica: updated " .. out, vim.log.levels.INFO)
  end)
end

function M.setup(opts)
  M.config = vim.tbl_deep_extend("force", M.config, opts or {})
  vim.api.nvim_create_user_command("ScientificaCite", function()
    M.insert_citation()
  end, { desc = "Insert citation from local Scientifica bridge" })
  vim.api.nvim_create_user_command("ScientificaBib", function(cmd)
    M.refresh_bib(cmd.args)
  end, { nargs = "?", desc = "Write references.bib from local Scientifica bridge" })
end

return M
