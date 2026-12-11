FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl python3 \
    tigervnc-standalone-server openbox wmctrl novnc websockify \
    fonts-dejavu-core fonts-liberation \
    chromium \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/browser
COPY launcher.py /opt/browser/launcher.py
COPY entrypoint.sh /opt/browser/entrypoint.sh
COPY rc.xml /root/.config/openbox/rc.xml
RUN chmod +x /opt/browser/entrypoint.sh

EXPOSE 6080 6081

ENTRYPOINT ["/opt/browser/entrypoint.sh"]
