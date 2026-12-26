/**
 * grandMA3 2.5 Lua plugin that builds a CueForge show inside the console.
 *
 * Unlike a macro, the plugin can make decisions at run time:
 * - checks the Sequence and Timecode slots and asks: use them, overwrite, next free slot, or pick a number;
 * - reuses Appearances that already exist with the CueForge name instead of duplicating them;
 * - targets the DataPool that is active when it runs;
 * - writes the Timecode XML with the final names and imports it into an empty slot
 *   (importing onto an existing Timecode made grandMA3 skip the events on onPC 2.5.1).
 *
 * API calls used here (ObjectList, Cmd, MessageBox with inputs/commands, DataPool().Sequences
 * children with .No/.Name, ShowData().Appearances, GetPath, io) all appear in plugins that already
 * run on Samu's grandMA3 onPC 2.5.1.
 *
 * `__CUEFORGE_DATA__` is replaced by a Lua table literal generated from the compiled show.
 */
export const MA3_PLUGIN_TEMPLATE = String.raw`-- CueForge show builder for grandMA3 2.5 (generated, do not edit)
local DATA = __CUEFORGE_DATA__

local TITLE = "CueForge: " .. DATA.title

local function log(msg)
  Printf("[CueForge] %s", tostring(msg))
end

-- Run one command line; stop the build if grandMA3 does not answer OK.
local function run(cmdline)
  log(cmdline)
  local ok, result = pcall(Cmd, cmdline)
  if not ok or (type(result) == "string" and result ~= "OK") then
    error("Command failed: " .. cmdline .. "\n" .. tostring(result), 0)
  end
end

local function q(s)
  s = tostring(s or "")
  s = s:gsub("\\", "\\\\"):gsub('"', '\\"')
  return '"' .. s .. '"'
end

local function children(obj)
  if not obj then return {} end
  local ok, kids = pcall(function() return obj:Children() end)
  if ok and kids then return kids end
  return {}
end

-- Pool contents as { [no] = name }.
local function pool_usage(pool)
  local used = {}
  for _, h in ipairs(children(pool)) do
    local no = tonumber(h.No)
    if no then used[no] = tostring(h.Name or "") end
  end
  return used
end

local function next_free(used, from)
  local n = math.max(1, from or 1)
  while used[n] ~= nil do n = n + 1 end
  return n
end

local function find_by_name(used, name)
  for no, n in pairs(used) do
    if n == name then return no end
  end
end

local function show_box(message, commands, inputs)
  return MessageBox({ title = TITLE, message = message, commands = commands, inputs = inputs })
end

local function info(message)
  show_box(message, { { value = 1, name = "OK" } })
end

local function describe(kind, no, used)
  if used[no] ~= nil then
    return kind .. " " .. no .. ": OCUPADO (" .. used[no] .. ")"
  end
  return kind .. " " .. no .. ": libre"
end

-- Ask where to build. Returns seq_no, tc_no, overwrite flags, or nil when cancelled.
local function choose_slots(seq_used, tc_used)
  local with_tc = DATA.includeTimecode
  local pref_seq, pref_tc = DATA.sequence.preferredNo, DATA.timecode.preferredNo
  local seq_busy = seq_used[pref_seq] ~= nil
  local tc_busy = with_tc and tc_used[pref_tc] ~= nil
  local free_seq = next_free(seq_used, pref_seq)
  local free_tc = next_free(tc_used, pref_tc)

  local message = describe("Sequence", pref_seq, seq_used) .. "\n"
  if with_tc then
    message = message .. describe("Timecode", pref_tc, tc_used) .. "\n\n" ..
      DATA.cueCount .. " cues y " .. DATA.eventCount .. " eventos " .. DATA.token .. "."
  else
    message = message .. "\n" .. DATA.cueCount .. " cues, sin Timecode."
  end

  local commands = { { value = 1, name = "Crear" } }
  if seq_busy or tc_busy then
    message = message .. "\n\nCrear: usa los numeros de abajo (por defecto, el siguiente libre)." ..
      "\nSobrescribir: borra lo ocupado en " .. pref_seq .. (with_tc and (" / " .. pref_tc) or "") .. " y lo reemplaza."
    table.insert(commands, { value = 2, name = "Sobrescribir" })
  end
  table.insert(commands, { value = 0, name = "Cancelar" })

  local inputs = {
    { name = "Sequence", value = tostring(seq_busy and free_seq or pref_seq), whiteFilter = "0123456789", vkPlugin = "NumericInput" },
  }
  if with_tc then
    table.insert(inputs, { name = "Timecode", value = tostring(tc_busy and free_tc or pref_tc), whiteFilter = "0123456789", vkPlugin = "NumericInput" })
  end
  local r = show_box(message, commands, inputs)
  if not r or not r.success or r.result == 0 then return nil end

  if r.result == 2 then
    return pref_seq, pref_tc, seq_busy, tc_busy
  end

  local seq_no = tonumber(r.inputs and r.inputs.Sequence) or free_seq
  local tc_no = with_tc and (tonumber(r.inputs and r.inputs.Timecode) or free_tc) or nil
  local over_seq, over_tc = seq_used[seq_no] ~= nil, with_tc and tc_used[tc_no] ~= nil
  if over_seq or over_tc then
    local c = show_box(
      (over_seq and describe("Sequence", seq_no, seq_used) .. "\n" or "") ..
      (over_tc and describe("Timecode", tc_no, tc_used) .. "\n" or "") ..
      "\nSe borrara y se reemplazara.",
      { { value = 1, name = "Sobrescribir" }, { value = 0, name = "Cancelar" } })
    if not c or not c.success or c.result ~= 1 then return nil end
  end
  return seq_no, tc_no, over_seq, over_tc
end

-- A Sequence name that no other slot uses (the Timecode track finds its Sequence by name).
local function unique_sequence_name(seq_used, seq_no)
  local base, name, n = DATA.sequence.name, DATA.sequence.name, 2
  while true do
    local owner = find_by_name(seq_used, name)
    if owner == nil or owner == seq_no then return name end
    name = base .. " #" .. n
    n = n + 1
  end
end

-- Reuse Appearances that already carry the CueForge name; create the missing ones in free slots.
local function ensure_appearances(created, reused)
  local pool = nil
  pcall(function() pool = ShowData().Appearances end)
  local used = pool_usage(pool)
  local numbers = {}
  local from = DATA.appearanceBaseNo
  for _, app in ipairs(DATA.appearances) do
    local existing = find_by_name(used, app.name)
    if existing then
      numbers[app.key] = existing
      table.insert(reused, app.name .. " (" .. existing .. ")")
    else
      local no = next_free(used, from)
      used[no] = app.name
      from = no + 1
      run("Store Appearance " .. no .. " " .. q(app.name) .. " /NoConfirm")
      run("Set Appearance " .. no .. " Property \"Color\" \"" .. app.color .. "\" \"BackR\" \"" .. app.r ..
        "\" \"BackG\" \"" .. app.g .. "\" \"BackB\" \"" .. app.b .. "\" \"BackAlpha\" \"255\"")
      numbers[app.key] = no
      table.insert(created, app.name .. " (" .. no .. ")")
    end
  end
  return numbers
end

local function xml(s)
  return (tostring(s):gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"):gsub('"', "&quot;"):gsub("'", "&apos;"))
end

-- The cue address grandMA3 resolves on import (RealtimeCmd ValCueDestination):
-- <DataPool no - 1>.6.<Sequence no - 1>.<Cue no * 1000>. The CueDestination name alone is ignored.
local function cue_address(dp_no, seq_no, cue_no)
  return (dp_no - 1) .. ".6." .. (seq_no - 1) .. "." .. math.floor(cue_no * 1000 + 0.5)
end

local function timecode_xml(seq_name, dp_name, dp_no, seq_no)
  local lines = {
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<GMA3 DataVersion="2.5.1.0">',
    '    <Timecode Name="' .. xml(DATA.timecode.name) .. '" Duration="' .. DATA.timecode.duration ..
      '" TCSlot="0" AutoStop="No" SwitchOff="Keep Playbacks" Goto="as Go" AssertPrevEvents="No" FrameReadout="' ..
      xml(DATA.timecode.frameReadout) .. '">',
    '        <TrackGroup Name="' .. xml(seq_name) .. '">',
    '            <MarkerTrack Name="Marker" />',
    '            <Track Name="' .. xml(seq_name) .. '" Target="' ..
      xml("ShowData.DataPools." .. dp_name .. ".Sequences." .. seq_name) .. '">',
    '                <TimeRange Duration="To End">',
    '                    <CmdSubTrack>',
  }
  for _, cue in ipairs(DATA.cues) do
    -- Cues that start by Time or Follow have no event: the cue before them sets them off.
    if cue.inTimecode then
    table.insert(lines, '                        <CmdEvent Name="' .. xml(DATA.token) .. '" Time="' .. cue.time ..
      '" CueDestination="' .. xml(cue.name) .. '">')
    table.insert(lines, '                            <RealtimeCmd ' .. DATA.realtimeCmdAttrs ..
      ' ExecToken="' .. xml(DATA.token) .. '" ValCueDestination="' .. cue_address(dp_no, seq_no, cue.no) .. '"/>')
    table.insert(lines, '                        </CmdEvent>')
    end
  end
  for _, l in ipairs({ '                    </CmdSubTrack>', '                </TimeRange>', '            </Track>',
    '        </TrackGroup>', '    </Timecode>', '</GMA3>' }) do
    table.insert(lines, l)
  end
  return table.concat(lines, "\n")
end

-- Folder the "Import Timecode Library" command reads from.
local function timecode_library_folder()
  local candidates = {
    function() return GetPath(Enums.PathType.UserTimecodes) end,
    function() return GetPath("timecodes") end,
  }
  for _, get in ipairs(candidates) do
    local ok, p = pcall(get)
    if ok and type(p) == "string" and p ~= "" and p:lower():find("timecodes") then return p end
  end
end

-- Write the Timecode XML with the final names; fall back to the file shipped in the ZIP.
local function prepare_timecode_file(seq_name, dp_name, dp_no, seq_no)
  local folder = timecode_library_folder()
  if folder then
    local sep = folder:find("\\", 1, true) and "\\" or "/"
    local path = folder .. sep .. DATA.timecode.generatedFileName
    local f = io.open(path, "wb")
    if f then
      f:write(timecode_xml(seq_name, dp_name, dp_no, seq_no))
      f:close()
      return DATA.timecode.generatedFileName, true
    end
  end
  return DATA.timecode.shippedFileName, false
end

-- The song macro: turns off the song selected before, selects this one and starts its Timecode,
-- which then follows the Timecode slot. Same lines as buildSongMacroLines in ma3SongMacro.ts.
local function song_macro_lines(seq_no, tc_no)
  local m = DATA.songMacro
  local lines = {
    { "Off Sequence $" .. m.seqVar, "Off previous song" },
    { "Off Timecode $" .. m.tcVar, "Off previous timecode" },
    { "SetGlobalVariable " .. m.seqVar .. " " .. seq_no, "Remember this song" },
  }
  if tc_no then
    table.insert(lines, { "SetGlobalVariable " .. m.tcVar .. " " .. tc_no, "Remember this timecode" })
  else
    table.insert(lines, { "DeleteGlobalVariable " .. m.tcVar, "This song has no timecode" })
  end
  table.insert(lines, { "Select Sequence " .. seq_no, "Select this song" })
  if tc_no then table.insert(lines, { "Go Timecode " .. tc_no, "Wait for the timecode" }) end
  return lines
end

-- Store the song macro, named like the song, in the same number as its Sequence. An older macro
-- of this song elsewhere is removed. When another macro holds that number, the first free one
-- after it is used. Returns its number.
local function store_song_macro(name, seq_no, tc_no)
  local used = pool_usage(DataPool().Macros)
  local old = find_by_name(used, name)
  if old then
    run("Delete Macro " .. old .. " /NoConfirm")
    used[old] = nil
  end
  local no = seq_no
  if used[no] ~= nil then no = next_free(used, seq_no) end
  run("Store Macro " .. no .. " " .. q(name) .. " /NoConfirm")
  for i, line in ipairs(song_macro_lines(seq_no, tc_no)) do
    local ref = "Macro " .. no .. "." .. i
    run("Store " .. ref .. " /NoConfirm")
    run("Set " .. ref .. " Property \"Command\" " .. q(line[1]))
    run("Set " .. ref .. " Property \"Name\" " .. q(line[2]))
  end
  return no
end

local function build()
  local dp = DataPool()
  local dp_name = tostring(dp.Name or "Default")
  local dp_no = tonumber(dp.No) or tonumber(tostring(dp.No or ""):match("^%d+")) or 1
  local seq_used = pool_usage(dp.Sequences)
  local tc_used = pool_usage(dp.Timecodes)

  local seq_no, tc_no, over_seq, over_tc = choose_slots(seq_used, tc_used)
  if not seq_no then log("Cancelled"); return end

  if over_seq then run("Delete Sequence " .. seq_no .. " /NoConfirm"); seq_used[seq_no] = nil end
  if over_tc then run("Delete Timecode " .. tc_no .. " /NoConfirm"); tc_used[tc_no] = nil end

  local seq_name = unique_sequence_name(seq_used, seq_no)
  local file, written = nil, true
  if DATA.includeTimecode then file, written = prepare_timecode_file(seq_name, dp_name, dp_no, seq_no) end
  if not written and (seq_name ~= DATA.sequence.name or dp_name ~= DATA.dataPool or seq_no ~= DATA.sequence.preferredNo) then
    error("No se pudo escribir el Timecode XML y el que viene en el ZIP apunta a " ..
      DATA.dataPool .. " / " .. DATA.sequence.name .. ", no a " .. dp_name .. " / " .. seq_name .. ".", 0)
  end

  run("ClearAll")
  run("Store Sequence " .. seq_no .. " " .. q(seq_name) .. " /NoConfirm")
  for _, cue in ipairs(DATA.cues) do
    local c = "Sequence " .. seq_no .. " Cue " .. cue.no
    run("Store " .. c .. " " .. q(cue.name) .. " /NoConfirm")
    run("Set " .. c .. " Property \"TrigType\" \"" .. cue.trig .. "\"")
    if cue.trigTime ~= "" then run("Set " .. c .. " Property \"TrigTime\" \"" .. cue.trigTime .. "\"") end
    run("Set " .. c .. " CueFade \"" .. cue.fade .. "\" CueDelay \"" .. cue.delay .. "\"")
    if cue.note and cue.note ~= "" then run("Set " .. c .. " Property \"Note\" " .. q(cue.note)) end
  end

  if DATA.includeTimecode then
    run("Import Timecode Library " .. q(file) .. " At Timecode " .. tc_no)
    run("Set Timecode " .. tc_no .. " Property \"TCSlot\" \"" .. DATA.timecodeSlot .. "\"")
  end
  local macro_no = store_song_macro(seq_name, seq_no, DATA.includeTimecode and tc_no or nil)

  local created, reused = {}, {}
  if DATA.includeAppearances then
    local numbers = ensure_appearances(created, reused)
    for _, cue in ipairs(DATA.cues) do
      local app_no = numbers[cue.appearance] or numbers[cue.category]
      if app_no then run("Assign Appearance " .. app_no .. " At Sequence " .. seq_no .. " Cue " .. cue.no) end
    end
  end

  local summary = "Sequence " .. seq_no .. " \"" .. seq_name .. "\" con " .. DATA.cueCount .. " cues"
  if DATA.includeTimecode then
    summary = summary .. "\nTimecode " .. tc_no .. " \"" .. DATA.timecode.name .. "\" (DataPool " .. dp_name .. ")"
  else
    summary = summary .. " (DataPool " .. dp_name .. "), sin Timecode"
  end
  summary = summary .. "\nMacro " .. macro_no .. " \"" .. seq_name .. "\": deja la cancion lista para correr"
  if DATA.includeTimecode then summary = summary .. " (Timecode en el slot " .. DATA.timecodeSlot .. ")" end
  if #created > 0 then summary = summary .. "\nAppearances creadas: " .. table.concat(created, ", ") end
  if #reused > 0 then summary = summary .. "\nAppearances reutilizadas: " .. table.concat(reused, ", ") end
  if not written then summary = summary .. "\n\nUse el Timecode XML del ZIP (" .. file .. ")." end
  if DATA.includeTimecode then
    summary = summary .. "\n\nRevisa en el Timecode que haya " .. DATA.eventCount .. " eventos."
  end
  info(summary)
end

local function main()
  local ok, err = pcall(build)
  if not ok then
    ErrPrintf("[CueForge] %s", tostring(err))
    info("Se detuvo la construccion:\n" .. tostring(err) .. "\n\nMira el System Monitor.")
  end
end

return main
`;
