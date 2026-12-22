from pipeline.compute.load import team_numbers_in
from pipeline.model.rp import RPModel, RPParams, rp_flags, walk_season


def test_rp_flags_by_season():
    bd = {"red": {"autoBonusAchieved": True, "coralBonusAchieved": False, "bargeBonusAchieved": True},
          "blue": {"autoBonusAchieved": False}}
    assert rp_flags(2025, bd, "red") == (True, False, True)
    assert rp_flags(2025, bd, "blue") is None  # incomplete breakdown
    assert rp_flags(2015, bd, "red") is None  # no bonus RPs before 2016
    assert rp_flags(2025, None, "red") is None


def test_model_learns_and_seeds_from_ace():
    model = RPModel(2024, RPParams(seed_scale=1.0, prior_mean=0.3))
    model.observe_aces([30.0] * 6)
    strong, weak = model.predict([1, 2, 3], [60.0, 60.0, 60.0]), model.predict([4, 5, 6], [15.0, 15.0, 15.0])
    assert strong[0] > 0.3 > weak[0]
    for _ in range(20):
        model.update([1, 2, 3], [None] * 3, (True, False))
        model.update([4, 5, 6], [None] * 3, (False, False))
    assert model.predict([1, 2, 3], [None] * 3)[0] > 0.8
    assert model.predict([4, 5, 6], [None] * 3)[0] < 0.15
    shares = model.team_shares()
    assert set(shares) == {1, 2, 3, 4, 5, 6} and len(shares[1]) == 2


def _match(key, n, red, blue, red_rp=None, blue_rp=None, played=True):
    keys = ("melodyBonusAchieved", "ensembleBonusAchieved")
    bd = None
    if red_rp is not None:
        bd = {"red": dict(zip(keys, red_rp)), "blue": dict(zip(keys, blue_rp))}
    return {
        "key": key, "comp_level": "qm", "set_number": 1, "match_number": n,
        "alliances": {"red": {"team_keys": [f"frc{t}" for t in red], "score": 50 if played else -1},
                      "blue": {"team_keys": [f"frc{t}" for t in blue], "score": 40 if played else -1}},
        "score_breakdown": bd,
    }


def test_walk_predicts_unplayed_matches_without_learning_from_them():
    matches = [
        _match("2024x_qm1", 1, [1, 2, 3], [4, 5, 6], (True, True), (False, False)),
        _match("2024x_qm2", 2, [1, 2, 3], [4, 5, 6], played=False),
        _match("2024x_sf1m1", 1, [1, 2, 3], [4, 5, 6], (True, True), (False, False)),
    ]
    matches[2]["comp_level"] = "sf"
    res = walk_season(2024, [("2024x", matches)], team_numbers_in, lambda mk, teams: [None] * len(teams))
    assert set(res.predictions) == {"2024x_qm1", "2024x_qm2"}  # playoffs award no RP
    first, second = res.predictions["2024x_qm1"], res.predictions["2024x_qm2"]
    assert len(first) == 4 and first[0] == first[2]  # no information before the first match
    assert second[0] > first[0] and second[2] < first[2]
