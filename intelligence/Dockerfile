FROM python:3.13.18-slim
WORKDIR /app
RUN python -m pip install --only-binary=:all: --no-cache-dir uv==0.13.13
COPY pyproject.toml uv.lock ./
RUN uv sync --group pdf --locked --no-build
COPY src src
COPY tests tests
COPY verify.sh .
CMD ["sh", "verify.sh"]
