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
# The SQLite driver's native library (needed for Asta files), unpacked once at build time from the pinned jar into a read-only path,
# so the reader never has to execute anything from /tmp and /tmp can stay no-execute.
RUN python -c "import glob,platform,zipfile,os;j=glob.glob('/usr/local/lib/python3.13/site-packages/mpxj/lib/sqlite-jdbc-*.jar');assert len(j)==1;a={'x86_64':'x86_64','aarch64':'aarch64'}[platform.machine()];os.makedirs('/app/native');open('/app/native/libsqlitejdbc.so','wb').write(zipfile.ZipFile(j[0]).read('org/sqlite/native/Linux/'+a+'/libsqlitejdbc.so'));os.chmod('/app/native/libsqlitejdbc.so',0o555)"
ENV PLANSURE_SQLITE_LIB_DIR=/app/native
RUN useradd --system --no-create-home --uid 10001 plansure
USER 10001
EXPOSE 8080
# /tmp may be (and by Docker's default for --tmpfs is) no-execute.
# Run with a read-only root filesystem, a small tmpfs at /tmp, no added capabilities and outbound traffic blocked:
#   docker run --read-only --tmpfs /tmp:rw,size=256m,mode=1777 --cap-drop ALL --security-opt no-new-privileges \
#     --memory 1g --cpus 1 --pids-limit 256 -e PLANSURE_PARSER_TOKEN=... -p 8080:8080 plansure-reader
CMD ["python", "plansure_service.py"]
