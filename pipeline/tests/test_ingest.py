from pipeline.cli import parse_years
from pipeline.ingest import alliances, matches, rankings
from pipeline.ingest.season import EVENT_COLUMNS, event_row, normalize_district_key
from pipeline.tba.keys import is_demo_team, is_surrogate_key, team_number


def test_parse_years():
    assert parse_years("2026") == [2026]
    assert parse_years("2024-2026") == [2024, 2025, 2026]
    assert parse_years("2019, 2022-2023,2019") == [2019, 2022, 2023]


def test_team_keys():
    assert team_number("frc254") == 254
    assert team_number("frc254B") == 254
    assert is_surrogate_key("frc254B") and not is_surrogate_key("frc254")
    assert is_demo_team(9999) and not is_demo_team(254)


def test_district_keys():
    assert normalize_district_key("2026fim") == "FIM"
    assert normalize_district_key("2026tx") == "TX"
    assert normalize_district_key("2019fit") == "FIT"
    assert normalize_district_key(None) is None


def test_district_ids_follow_tba_history():
    from pipeline.ingest.season import district_ids

    ids = district_ids(
        [[
            {"year": 2024, "abbreviation": "fit", "key": "2024fit"},
            {"year": 2026, "abbreviation": "tx", "key": "2026tx"},
        ]],
        ["FIT", "TX"],
    )
    assert ids["FIT"] == "TX"
    assert ids["TX"] == "TX"


def test_match_row_keeps_b_teams_and_unplayed_scores():
    m = {
        "key": "2026miket_qm1", "event_key": "2026miket", "comp_level": "qm", "match_number": 1, "set_number": 1,
        "alliances": {
            "red": {"score": -1, "team_keys": ["frc1", "frc2", "frc3B"], "surrogate_team_keys": ["frc2"],
                    "dq_team_keys": []},
            "blue": {"score": -1, "team_keys": ["frc4", "frc5", "frc6"], "surrogate_team_keys": [],
                     "dq_team_keys": ["frc6", "frc4"]},
        },
        "winning_alliance": None, "score_breakdown": None, "predicted_time": 1772900000,
        "videos": [{"type": "tba", "key": "x"}, {"type": "youtube", "key": "abc123"}],
    }
    row = dict(zip(matches.COLUMNS, matches.match_row(m)))
    assert row["red_teams"] == "1,2,3B" and row["blue_teams"] == "4,5,6"
    assert row["red_score"] == -1 and row["winning_alliance"] == ""
    assert row["predicted_time"] == 1772900000
    assert row["youtube_key"] == "abc123"
    assert row["score_breakdown"] is None
    assert row["surrogate_teams"] == "2" and row["dq_teams"] == "6,4"
    m["alliances"]["red"]["surrogate_team_keys"] = []
    m["alliances"]["blue"]["dq_team_keys"] = []
    row = dict(zip(matches.COLUMNS, matches.match_row(m)))
    assert row["surrogate_teams"] is None and row["dq_teams"] is None


def test_rankings_rows():
    payload = {"rankings": [
        {"team_key": "frc254", "rank": 1, "record": {"wins": 10, "losses": 1, "ties": 0}, "dq": 0,
         "sort_orders": [3.2, 140.5, 0]},
        {"team_key": "frc254B", "rank": 2, "record": {"wins": 1, "losses": 0, "ties": 0}, "dq": 0,
         "sort_orders": [1, 0, 0]},
    ]}
    rows = rankings._rows("2026casj", payload)
    assert rows == [("2026casj", 254, 1, 10, 1, 0, 0, 3.2, [3.2, 140.5, 0.0])]

    rows_2015 = rankings._rows("2015casj", {"rankings": [
        {"team_key": "frc254", "rank": 1, "qual_average": 117.6, "dq": 0, "sort_orders": [117.6]},
    ]})
    assert rows_2015[0][3] == 118  # 2015 ranked by qualification average, shown in the wins column


def test_event_row_week_and_district():
    e = {"key": "2026txhou", "name": "Houston", "week": 2, "district": {"key": "2026tx", "abbreviation": "tx",
         "display_name": "FIRST In Texas"}, "webcasts": [{"type": "youtube", "channel": "abc"}],
         "event_type_string": "District", "event_type": 1}
    row = dict(zip(EVENT_COLUMNS, event_row(e)))
    assert len(event_row(e)) == len(EVENT_COLUMNS)
    assert row["event_key"] == "2026txhou" and row["district_key"] == "2026tx"
    assert row["week"] == 2 and row["webcast_type"] == "youtube" and row["event_type"] == "District"
    assert dict(zip(EVENT_COLUMNS, event_row({"key": "2026x", "week": None})))["week"] is None


def test_alliances_compact():
    payload = [{"name": "Alliance 1", "picks": ["frc1", "frc2", "frc3"], "declines": [],
                "backup": None, "status": {"level": "f", "status": "won", "record": {"wins": 2, "losses": 0, "ties": 0},
                                           "current_level_record": {}, "playoff_average": None}}]
    assert alliances.compact(payload) == [{"picks": ["frc1", "frc2", "frc3"], "name": "Alliance 1",
                                           "status": {"level": "f", "status": "won",
                                                      "record": {"wins": 2, "losses": 0, "ties": 0}}}]
    assert alliances.compact([]) is None
