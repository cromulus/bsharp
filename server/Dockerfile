FROM python:3.13-alpine
WORKDIR /app
COPY server/ /app/
RUN pip install --no-cache-dir --require-hashes -r /app/requirements.txt
RUN addgroup -S bsharp && adduser -S -G bsharp bsharp && mkdir /data && chown bsharp:bsharp /data
USER bsharp
EXPOSE 8081
CMD ["python", "-u", "/app/sync.py"]
