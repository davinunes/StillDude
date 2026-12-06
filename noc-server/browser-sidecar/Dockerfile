FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl python3 \
    xvfb openbox wmctrl x11vnc novnc websockify \
    fonts-dejavu-core fonts-liberation \
    && curl -fsSL "https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb" -o /tmp/chrome.deb \
    && apt-get install -y --no-install-recommends /tmp/chrome.deb \
    && rm -f /tmp/chrome.deb \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/browser
COPY launcher.py /opt/browser/launcher.py
COPY entrypoint.sh /opt/browser/entrypoint.sh
COPY rc.xml /root/.config/openbox/rc.xml
RUN chmod +x /opt/browser/entrypoint.sh

EXPOSE 6080 6081

ENTRYPOINT ["/opt/browser/entrypoint.sh"]
