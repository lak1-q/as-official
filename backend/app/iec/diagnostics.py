"""Backend-independent compiler diagnostics."""
class CompileError(Exception):
    def __init__(self, message: str, line: int = 0, col: int = 0):
        super().__init__(message)
        self.message, self.line, self.col = message, line, col
        self.end_line, self.end_col = 0, 0

    def to_dict(self) -> dict:
        result = {"message": self.message, "line": self.line, "col": self.col}
        if self.end_line:
            result.update(end_line=self.end_line, end_col=self.end_col)
        for field in ("where", "element_id"):
            if getattr(self, field, None):
                result[field] = getattr(self, field)
        return result
