import json
from pathlib import Path
import sys

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
AI_WORKER_DIR = REPO_ROOT / "services" / "ai-worker"
sys.path.insert(0, str(AI_WORKER_DIR))

import garment_sizing  # noqa: E402


def _make_meas(chest: float, waist: float, inseam: float = 76.0, shoulder: float = 44.0, hips: float = 94.0):
    return {
        "so_do_may_mac_cm": {
            "vong_nguc": chest,
            "vong_eo": waist,
            "dai_chan_inseam": inseam,
            "rong_vai": shoulder,
            "vong_mong": hips,
        }
    }


def test_tc_py_01_standard_male_and_female_recommendations():
    """TC-PY-01: Standard male & female measurements return valid XS-XXL / US / EU / UK sizes and load shared size charts."""
    # Verify shared/size-charts.json was actually loaded (not empty fallback)
    assert garment_sizing.SIZE_CHARTS, "BUG: SIZE_CHARTS failed to load shared/size-charts.json (wrong parent path)"

    male_res = garment_sizing.recommend_garment_sizes(_make_meas(94.0, 80.0, 78.0, 44.0, 95.0), gender="male")
    assert male_res["topwear"]["asia"] in {"XS", "S", "M", "L", "XL", "XXL"}
    assert male_res["topwear"]["eu"]
    assert male_res["topwear"]["us"]
    assert male_res["topwear"]["uk"]
    assert male_res["bottomwear"]["waist_inches"] > 0
    assert male_res["bottomwear"]["inseam_inches"] in {28, 30, 32, 34, 36}

    female_res = garment_sizing.recommend_garment_sizes(_make_meas(86.0, 68.0, 74.0, 38.0, 92.0), gender="female")
    assert female_res["topwear"]["asia"] in {"XS", "S", "M", "L", "XL", "XXL"}
    assert female_res["bottomwear"]["asia"] in {"XS", "S", "M", "L", "XL", "XXL"}


def test_tc_py_02_monotonicity_across_sizes():
    """TC-PY-02: Larger chest/waist measurements never recommend a smaller size index than a smaller body."""
    size_order = {"XS": 0, "S": 1, "M": 2, "L": 3, "XL": 4, "XXL": 5}
    small = garment_sizing.recommend_garment_sizes(_make_meas(82.0, 68.0, 72.0, 39.0, 88.0), gender="male")
    medium = garment_sizing.recommend_garment_sizes(_make_meas(93.0, 78.0, 76.0, 43.0, 95.0), gender="male")
    large = garment_sizing.recommend_garment_sizes(_make_meas(105.0, 88.0, 80.0, 47.0, 104.0), gender="male")

    assert size_order[small["topwear"]["asia"]] <= size_order[medium["topwear"]["asia"]]
    assert size_order[medium["topwear"]["asia"]] <= size_order[large["topwear"]["asia"]]
    assert size_order[small["bottomwear"]["asia"]] <= size_order[medium["bottomwear"]["asia"]]
    assert size_order[medium["bottomwear"]["asia"]] <= size_order[large["bottomwear"]["asia"]]


@pytest.mark.parametrize(
    "bad_meas",
    [
        _make_meas(0.0, 0.0, 0.0, 0.0, 0.0),
        _make_meas(-50.0, -20.0, -10.0, -5.0, -30.0),
        _make_meas(220.0, 190.0, 120.0, 70.0, 210.0),
    ],
)
def test_tc_py_03_boundary_and_negative_inputs_never_produce_negative_garment_values(bad_meas):
    """TC-PY-03: Zero, negative, and extreme anthropometric inputs must not yield negative waist_inches or negative ease."""
    res = garment_sizing.recommend_garment_sizes(bad_meas, gender="unknown_gender")
    assert res["bottomwear"]["waist_inches"] > 0, (
        f"BUG: Invalid/negative waist produced non-positive waist_inches={res['bottomwear']['waist_inches']}"
    )
    ease = res["ease_allowance_recommendation"]
    assert ease["slim_fit_chest_cm"] > 0
    assert ease["regular_fit_chest_cm"] > 0
    assert ease["trouser_waist_ease_cm"] > 0


def test_tc_py_04_app_py_endpoints_and_error_handling_contract():
    """TC-PY-04: FastAPI ai-worker app.py defines /api/v1/info, /api/v1/measure, /api/v1/segment-person and 400/503 guards."""
    app_src = (AI_WORKER_DIR / "app.py").read_text(encoding="utf-8")
    assert '/api/v1/info' in app_src
    assert '/api/v1/measure' in app_src
    assert '/api/v1/segment-person' in app_src, (
        "BUG: /api/v1/segment-person endpoint is missing from services/ai-worker/app.py"
    )
    assert 'status_code=503' in app_src
    assert 'status_code=400' in app_src


def test_tc_py_05_size_charts_loads_independent_of_cwd(monkeypatch):
    """TC-PY-05: garment_sizing.py must locate shared/size-charts.json even when cwd is services/ai-worker."""
    import importlib

    monkeypatch.chdir(AI_WORKER_DIR)
    reloaded = importlib.reload(garment_sizing)
    try:
        assert reloaded.SIZE_CHARTS, (
            "BUG: garment_sizing.py line 14 uses parent.parent/'shared' instead of parent.parent.parent/'shared', "
            "leaving SIZE_CHARTS empty when started from services/ai-worker/"
        )
    finally:
        monkeypatch.chdir(REPO_ROOT)
        importlib.reload(garment_sizing)


def test_tc_py_06_app_py_cors_and_upload_size_hardening():
    """TC-PY-06: ai-worker app.py must not pair allow_origins=['*'] with allow_credentials=True and must cap upload bytes."""
    app_src = (AI_WORKER_DIR / "app.py").read_text(encoding="utf-8")
    has_wildcard_creds = 'allow_origins=["*"]' in app_src and 'allow_credentials=True' in app_src
    assert not has_wildcard_creds, (
        "BUG: services/ai-worker/app.py pairs allow_origins=['*'] with allow_credentials=True (OWASP CORS misconfiguration)"
    )
    assert 'MAX_UPLOAD_BYTES' in app_src or 'len(contents) >' in app_src, (
        "BUG: services/ai-worker/app.py reads unbounded UploadFile into RAM without byte size limit check"
    )
