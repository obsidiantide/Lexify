"""Case-insensitive text matching that treats user input literally.

`column.ilike(text)` was used as a case-insensitive "equals", but in LIKE the
characters `%` and `_` are wildcards. A lookup for "100%" then matched every
word starting with "100", "c_t" matched "cat", and "/delete %" removed a
word the user never named. Escaping them makes the user's text literal.
"""

from sqlalchemy import ColumnElement
from sqlalchemy.orm import InstrumentedAttribute

ESCAPE = "\\"


def escape_like(text: str) -> str:
    """Escape LIKE wildcards (and the escape character itself) in `text`."""
    return (
        text.replace(ESCAPE, ESCAPE * 2)
        .replace("%", ESCAPE + "%")
        .replace("_", ESCAPE + "_")
    )


def ilike_exact(column: InstrumentedAttribute[str], text: str) -> ColumnElement[bool]:
    """`column` equals `text` ignoring case and surrounding whitespace."""
    return column.ilike(escape_like(text.strip()), escape=ESCAPE)


def ilike_contains(column: InstrumentedAttribute[str], text: str) -> ColumnElement[bool]:
    """`column` contains `text` literally, ignoring case."""
    return column.ilike(f"%{escape_like(text)}%", escape=ESCAPE)
