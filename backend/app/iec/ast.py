"""Узлы выражений с диапазоном исходного текста и разрешённым типом."""
from dataclasses import dataclass


@dataclass(frozen=True)
class SourceSpan:
    line: int
    col: int
    end_line: int
    end_col: int


@dataclass
class Expression:
    kind: str
    operands: tuple
    span: SourceSpan
    resolved_type: object = None

    # Последовательный интерфейс сохраняет общий обход ST и IL.
    def __getitem__(self, index):
        return (self.kind, *self.operands)[index]

    def __iter__(self):
        return iter((self.kind, *self.operands))

    def __len__(self):
        return len(self.operands) + 1
