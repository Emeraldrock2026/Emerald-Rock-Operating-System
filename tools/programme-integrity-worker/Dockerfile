# PlanSure native reader: Asta Powerproject .pp and Microsoft Project .mpp -> strict normalised JSON.
# Not deployed anywhere. Building or hosting this needs Dan's separate approval (see README.md).
# Base images are pinned by digest (resolved 27/12/2026); bump them deliberately and re-run tests/run.py.
FROM eclipse-temurin:21-jre-jammy@sha256:c49679030e6d840bd2ec87f6f0fe4bef44f788db4b80128c2b09f71563aa1a7f AS java

FROM python:3.13-slim-bookworm@sha256:e7eb637a371cde6969075753238611dfda78dc9eeea4b5790708ebf4f1addee7
COPY --from=java /opt/java/openjdk /opt/java/openjdk
ENV JAVA_HOME=/opt/java/openjdk PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8080
WORKDIR /app
COPY requirements.lock .
RUN pip install --no-cache-dir --require-hashes --no-deps -r requirements.lock
COPY plansure_convert.py plansure_service.py NOTICE.md ./
RUN useradd --system --no-create-home --uid 10001 plansure
USER 10001
EXPOSE 8080
# Run with a read-only root filesystem, a small tmpfs at /tmp, no added capabilities and outbound traffic blocked:
#   docker run --read-only --tmpfs /tmp:rw,size=256m,mode=1777 --cap-drop ALL --security-opt no-new-privileges \
#     --memory 1g --cpus 1 --pids-limit 256 -e PLANSURE_PARSER_TOKEN=... -p 8080:8080 plansure-reader
CMD ["python", "plansure_service.py"]
