from chartforge.charts.chart_writer import write_chart, TRACK_NAMES
from chartforge.charts.mapping import RESOLUTION, map_pitched, seconds_to_tick
from chartforge.charts.song_ini import write_song_ini
from chartforge.audio.transcription import Note


def test_chart_has_required_sections():
    tracks = {"guitar": [(0, 0, 0), (192, 4, 96)]}
    out = write_chart("Song", "Artist", 120.0, "song.ogg", tracks)
    assert "[Song]" in out
    assert "[SyncTrack]" in out
    assert f"[{TRACK_NAMES['guitar']}]" in out
    assert f"Resolution = {RESOLUTION}" in out
    assert 'Charter = "AI Generated"' in out


def test_sync_track_encodes_bpm():
    out = write_chart("S", "A", 120.0, "song.ogg", {})
    # 120 BPM -> 120000 in the .chart milli-BPM convention
    assert "0 = B 120000" in out


def test_seconds_to_tick_at_120bpm():
    # one second at 120 BPM == 2 quarter notes == 2 * RESOLUTION ticks
    assert seconds_to_tick(1.0, 120.0) == 2 * RESOLUTION


def test_map_pitched_clamps_frets():
    notes = [Note(0.0, 0.1, 40), Note(0.5, 0.1, 76)]
    events = map_pitched(notes, 120.0)
    frets = {fret for _, fret, _ in events}
    assert frets <= {0, 1, 2, 3, 4}
    assert min(f for _, f, _ in events) == 0
    assert max(f for _, f, _ in events) == 4


def test_song_ini_structure():
    ini = write_song_ini("My Song", "Me", 128.4)
    assert ini.startswith("[song]")
    assert "name = My Song" in ini
    assert "charter = AI Generated" in ini
    assert "128.4" in ini
