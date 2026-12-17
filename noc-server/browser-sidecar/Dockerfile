FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV JAVA_HOME=/opt/jre8
ENV _JAVA_AWT_WM_NONREPARENTING=1
ENV XMODIFIERS=""
ENV GTK_IM_MODULE=""
ENV QT_IM_MODULE=""

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl python3 \
    tigervnc-standalone-server openbox wmctrl novnc websockify \
    x11-xkb-utils \
    fonts-dejavu-core fonts-liberation \
    chromium \
    icedtea-netx xdg-utils \
    && rm -rf /var/lib/apt/lists/* \
    && arch="$(dpkg --print-architecture)" \
    && if [ "$arch" = "arm64" ]; then temurin_arch="aarch64"; else temurin_arch="x64"; fi \
    && mkdir -p /opt/jre8 \
    && curl -fsSL "https://api.adoptium.net/v3/binary/latest/8/ga/linux/${temurin_arch}/jre/hotspot/normal/eclipse" -o /tmp/jre8.tar.gz \
    && tar -xzf /tmp/jre8.tar.gz -C /opt/jre8 --strip-components=1 \
    && rm -f /tmp/jre8.tar.gz \
    && for f in /etc/java-*-openjdk/security/java.security /opt/jre8/lib/security/java.security; do \
         [ -f "$f" ] && sed -i -E 's/^(jdk\.(tls|jar|certpath)\.disabledAlgorithms=)/#\1/' "$f"; \
       done \
    && printf '\n--add-opens=java.desktop/java.awt=ALL-UNNAMED\n--add-opens=java.desktop/java.awt.peer=ALL-UNNAMED\n--add-opens=java.desktop/sun.awt=ALL-UNNAMED\n--add-opens=java.desktop/sun.awt.X11=ALL-UNNAMED\n--add-opens=java.desktop/javax.swing=ALL-UNNAMED\n--add-opens=java.base/java.lang=ALL-UNNAMED\n--add-opens=java.base/java.lang.reflect=ALL-UNNAMED\n' >> /usr/share/icedtea-web/bin/itw-modularjdk.args \
    && mkdir -p /etc/xdg /etc/chromium/policies/managed \
    && printf '[Default Applications]\napplication/x-java-jnlp-file=icedtea-netx-javaws.desktop\n' > /etc/xdg/mimeapps.list \
    && xdg-mime default icedtea-netx-javaws.desktop application/x-java-jnlp-file \
    && echo '{"AutoOpenFileTypes": ["jnlp"], "DownloadRestrictions": 0, "SafeBrowsingEnabled": false}' > /etc/chromium/policies/managed/jnlp_policy.json

WORKDIR /opt/browser
COPY launcher.py /opt/browser/launcher.py
COPY entrypoint.sh /opt/browser/entrypoint.sh
COPY rc.xml /root/.config/openbox/rc.xml
RUN chmod +x /opt/browser/entrypoint.sh

EXPOSE 6080 6081

ENTRYPOINT ["/opt/browser/entrypoint.sh"]
