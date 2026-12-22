from pipeline.compute.ranks import RankInput, TeamMeta, compute_ranks
from pipeline.compute.predict import compact_slot, slot_ace
from pipeline.model.rating import Rating, _played, walk_season


def _m(red, blue, winner=""):
    return {"alliances": {"red": {"score": red}, "blue": {"score": blue}}, "winning_alliance": winner}


def test_unplayed_matches_are_not_counted():
    assert not _played(_m(-1, -1))
    assert not _played(_m(None, 10))
    assert _played(_m(0, 0))
    assert _played(_m(55, 40, "red"))


def test_compact_slot_is_the_three_phases():
    snap = {"a": 10.123, "t": 25.456, "e": 8.0, "ace": 43.579}
    slot = compact_slot(snap)
    assert slot == (10.12, 25.46, 8.0)
    assert abs(slot_ace(slot) - snap["ace"]) < 0.02


def test_ace_is_the_sum_of_the_phases():
    rating = Rating(12.5, 30.0, 7.5)
    assert rating.ace == 50.0


def test_walk_predicts_unplayed_matches_without_a_score():
    matches = [
        {
            "key": "2026test_qm1",
            "event_key": "2026test",
            "comp_level": "qm",
            "set_number": 1,
            "match_number": 1,
            "winning_alliance": "red",
            "alliances": {
                "red": {"team_keys": ["frc1", "frc2", "frc3"], "score": 80},
                "blue": {"team_keys": ["frc4", "frc5", "frc6"], "score": 40},
            },
            "score_breakdown": {
                "red": {"autoPoints": 20, "endGameTowerPoints": 10, "foulPoints": 0,
                        "autoTowerRobot1": "None", "autoTowerRobot2": "None", "autoTowerRobot3": "None",
                        "endGameTowerRobot1": "None", "endGameTowerRobot2": "None", "endGameTowerRobot3": "None"},
                "blue": {"autoPoints": 10, "endGameTowerPoints": 0, "foulPoints": 0,
                         "autoTowerRobot1": "None", "autoTowerRobot2": "None", "autoTowerRobot3": "None",
                         "endGameTowerRobot1": "None", "endGameTowerRobot2": "None", "endGameTowerRobot3": "None"},
            },
        },
        {
            "key": "2026test_qm2",
            "event_key": "2026test",
            "comp_level": "qm",
            "set_number": 1,
            "match_number": 2,
            "winning_alliance": "",
            "alliances": {
                "red": {"team_keys": ["frc1", "frc2", "frc3"], "score": -1},
                "blue": {"team_keys": ["frc4", "frc5", "frc6"], "score": -1},
            },
            "score_breakdown": None,
        },
    ]
    result = walk_season(2026, matches, {})
    assert "2026test_qm2" in result.win_prob
    assert 0.0 < result.win_prob["2026test_qm2"] < 1.0
    red = result.snapshots["2026test_qm2"][1]
    assert abs(red.ace - (red.auto + red.teleop + red.endgame)) < 1e-9
    assert result.records[1] == (1, 0, 0)


def test_competition_ranks_share_ties_and_skip_ineligible():
    fim = TeamMeta("USA", "MI", "FIM", "FIRST In Michigan")
    meta = {1: fim, 2: fim, 3: TeamMeta("USA", "CA", None, None), 9999: fim, 5: fim}
    ranks = compute_ranks(
        [RankInput(1, 50.0, 10), RankInput(2, 50.0, 8), RankInput(3, 40.0, 9),
         RankInput(9999, 90.0, 9), RankInput(5, 0.0, 0)],
        meta,
    )
    assert ranks[1].rank_global == 1 and ranks[2].rank_global == 1 and ranks[3].rank_global == 3
    assert 9999 not in ranks or ranks[9999].rank_global is None
    assert ranks[1].count_global == 3
    assert ranks[3].rank_district is None
    assert ranks[1].rank_district == 1 and ranks[1].count_district == 2
