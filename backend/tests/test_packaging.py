import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_pyproject_dependencies_match_requirements():
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())
    requirements = [line for line in (ROOT / "requirements.txt").read_text().splitlines() if line.strip()]
    assert pyproject["project"]["dependencies"] == requirements
