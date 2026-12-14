# grandMA3 onPC 2.5.1.1 fixtures

Files here were accepted by a real grandMA3 onPC 2.5.1.1 (Windows) and produced a working show.
Do not edit them by hand: if the exporter output changes, re-validate on a console or onPC first.

- `timecode_cueforge_test.xml`: Timecode XML written by the CueForge build plugin and imported with
  `Import Timecode Library ... At Timecode N` (2026-12-14). Result: one track on Sequence "CueForge Test"
  with 4 Go+ events at 2.000, 8.500, 15.000 and 20.000 s that fire Intro, Verse, Hit and Chorus.
  Show: 30 fps, Sequence/Timecode "CueForge Test", DataPool "Default", fade 1 s, no offset.

- `native_export_goto.xml`: `Export Timecode 101` from onPC 2.5.1.1 after setting event 1 to Goto in
  the show (2026-12-14). This is MA3's own layout: the token lives in `<RealtimeCmd ... ExecToken="Goto"/>`
  and in `Name`; a `Token="..."` attribute is ignored on import, so every event fell back to Go+.
  Note: in the show the 4 events had an empty CueDestination; the CueDestination values in this export
  are what MA3 resolved on export, not stored values.
- `timecode_cueforge_test.xml` uses the old `Token=` layout: its timing imported fine but its tokens
  were ignored (all Go+). Kept only as a timing reference.
- `candidate_goto_import.xml`: what the exporter now writes for the 4-cue test show with Goto.
  Confirmed on onPC 2.5.1.1 (2026-12-14): imported with Import Timecode Library, events come in as Goto.
