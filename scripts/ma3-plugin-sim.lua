-- Runs a CueForge grandMA3 build plugin against a fake grandMA3 API, for local checks:
--   lua scripts/ma3-plugin-sim.lua <plugin.lua> <scenario> [answer]
-- scenario: empty | busy | busy-same-name
-- answer:   create (default) | overwrite | cancel | pick:<seq>,<tc>
-- Prints every command the plugin sends and every dialog it shows.
local plugin_path, scenario, answer = arg[1], arg[2] or "empty", arg[3] or "create"

local function pool(entries)
  local p = { items = entries or {} }
  function p:Children()
    local list = {}
    for no, name in pairs(self.items) do table.insert(list, { No = no, Name = name }) end
    table.sort(list, function(a, b) return a.No < b.No end)
    return list
  end
  return p
end

local seqs, tcs, apps = pool(), pool(), pool()
if scenario == "busy" or scenario == "busy-same-name" then
  seqs.items[101] = scenario == "busy-same-name" and "CueForge Test" or "Otra cancion"
  seqs.items[102] = "Otra mas"
  tcs.items[101] = "Otro TC"
  apps.items[101] = "CF_Structure"
  apps.items[103] = "Cliente"
end

function DataPool() return { Name = "CANCIONES", Sequences = seqs, Timecodes = tcs } end
function ShowData() return { Appearances = apps } end
Enums = { PathType = { UserTimecodes = 1 } }
local tmp = os.getenv("TMPDIR") or "/tmp"
function GetPath(kind) if kind == 1 then return tmp .. "/ma3sim/gma3_library/datapools/timecodes" end end
os.execute("mkdir -p " .. tmp .. "/ma3sim/gma3_library/datapools/timecodes")
function Printf(fmt, ...) end
function ErrPrintf(fmt, ...) print("ERR " .. string.format(fmt, ...)) end

function Cmd(line)
  print("CMD " .. line)
  local seq = line:match("^Store Sequence (%d+) \"") ; if seq and not line:find(" Cue ") then seqs.items[tonumber(seq)] = line:match("\"(.-)\"") end
  local ds = line:match("^Delete Sequence (%d+)") ; if ds then seqs.items[tonumber(ds)] = nil end
  local dt = line:match("^Delete Timecode (%d+)") ; if dt then tcs.items[tonumber(dt)] = nil end
  local it = line:match("At Timecode (%d+)$") ; if it then
    if tcs.items[tonumber(it)] then return "Import onto an existing Timecode" end
    tcs.items[tonumber(it)] = "imported"
  end
  local sa = line:match("^Store Appearance (%d+)") ; if sa then apps.items[tonumber(sa)] = line:match("\"(.-)\"") end
  return "OK"
end

local box = 0
function MessageBox(d)
  box = box + 1
  print("BOX " .. box .. ": " .. d.message:gsub("\n", " | "))
  local names = {}
  for _, c in ipairs(d.commands or {}) do table.insert(names, c.value .. "=" .. c.name) end
  print("    buttons: " .. table.concat(names, ", "))
  local inputs = {}
  for _, i in ipairs(d.inputs or {}) do inputs[i.name] = i.value; print("    input " .. i.name .. " = " .. i.value) end
  if box == 1 then
    if answer == "cancel" then return { success = true, result = 0 } end
    if answer == "overwrite" then return { success = true, result = 2, inputs = inputs } end
    local s, t = answer:match("^pick:(%d+),(%d+)$")
    if s then inputs.Sequence, inputs.Timecode = s, t end
    return { success = true, result = 1, inputs = inputs }
  end
  return { success = true, result = 1 }
end

local main = dofile(plugin_path)
main()
