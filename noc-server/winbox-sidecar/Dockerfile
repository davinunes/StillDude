FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive \
    WINBOX_VERSION=4.5

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl unzip python3 \
    tigervnc-standalone-server openbox wmctrl novnc websockify \
    fonts-dejavu-core \
    libgl1 libegl1 libxkbcommon-x11-0 libxcb-cursor0 \
    libxcb-icccm4 libxcb-image0 libxcb-keysyms1 libxcb-randr0 \
    libxcb-render-util0 libxcb-shape0 libxcb-xinerama0 \
    libfontconfig1 libdbus-1-3 libnss3 libasound2t64 \
    libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libxtst6 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/winbox
RUN curl -fsSL "https://download.mikrotik.com/routeros/winbox/${WINBOX_VERSION}/WinBox_Linux.zip" -o /tmp/winbox.zip \
    && unzip -q /tmp/winbox.zip -d /opt/winbox \
    && rm -f /tmp/winbox.zip \
    && chmod +x /opt/winbox/WinBox

COPY launcher.py /opt/winbox/launcher.py
COPY entrypoint.sh /opt/winbox/entrypoint.sh
COPY rc.xml /root/.config/openbox/rc.xml
RUN chmod +x /opt/winbox/entrypoint.sh

EXPOSE 6080 6081

ENTRYPOINT ["/opt/winbox/entrypoint.sh"]
