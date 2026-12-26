# Auraplex (Huly) on Nomad (auraplex01).
#
# CI (.github/workflows/deploy.yml) builds the Auraplex images, pushes them to Harbor
# under the next release tag (v9, v10, ...) and runs
#   nomad job run -var registry=<harbor host>:<port>/<project> -var image_tag=<tag> deploy/nomad/huly.nomad.hcl
# with NOMAD_VAR_harbor_username / NOMAD_VAR_harbor_password set to the Harbor login.
# Only the "app" group uses those images, so a deploy restarts the Auraplex services
# and leaves the "data" group (databases, queue, search, pinned services) running.
# A rollout that fails its health checks reverts to the last healthy version.
#
# Manual run (the tag must already be in Harbor):
#   NOMAD_VAR_harbor_username=... NOMAD_VAR_harbor_password=... \
#     nomad job run -var registry=<harbor host>:<port>/<project> -var image_tag=v9 deploy/nomad/huly.nomad.hcl
#
# Secrets: Nomad variable "nomad/jobs/huly" with keys
#   postgres_password, secret, s3_access_key, s3_secret_key, s3_region,
#   waha_api_key, waha_hook_secret

variable "image_tag" {
  type        = string
  description = "Release tag of the Auraplex images in Harbor, for example v10 (CI passes it)."
}

variable "registry" {
  type        = string
  description = "Harbor registry and project, <host>:<port>/<project> (kept out of this repository)."
}

variable "harbor_username" {
  type        = string
  description = "Harbor login Nomad pulls the images with (a robot account)."
}

variable "harbor_password" {
  type = string
}

job "huly" {
  datacenters = ["dmz"]
  type        = "service"
  priority    = 70

  constraint {
    attribute = "${node.unique.name}"
    value     = "auraplex01"
  }

  # ================== DATA LAYER AND PINNED SERVICES ==================
  # Nothing here changes on a normal deploy, so these keep running.

  group "data" {
    count = 1

    network {
      mode = "host"
    }

    volume "postgres-data" {
      type      = "host"
      source    = "huly-postgres-data"
      read_only = false
    }

    volume "elastic-data" {
      type      = "host"
      source    = "huly-elastic-data"
      read_only = false
    }

    volume "redpanda-data" {
      type      = "host"
      source    = "huly-redpanda-data"
      read_only = false
    }

    restart {
      attempts = 10
      interval = "10m"
      delay    = "15s"
      mode     = "delay"
    }

    task "postgres" {
      driver = "docker"

      volume_mount {
        volume      = "postgres-data"
        destination = "/var/lib/postgresql/data"
        read_only   = false
      }

      config {
        image        = "postgres:16-alpine"
        network_mode = "host"
        args         = ["-p", "5433", "-c", "listen_addresses=127.0.0.1"]
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
POSTGRES_USER=huly
POSTGRES_DB=huly
POSTGRES_PASSWORD={{ with nomadVar "nomad/jobs/huly" }}{{ .postgres_password }}{{ end }}
PGDATA=/var/lib/postgresql/data/pgdata
EOT
      }

      resources {
        cpu    = 1000
        memory = 1024
      }
    }

    task "elasticsearch" {
      driver = "docker"

      volume_mount {
        volume      = "elastic-data"
        destination = "/usr/share/elasticsearch/data"
        read_only   = false
      }

      config {
        image        = "elasticsearch:7.14.2"
        network_mode = "host"
        command      = "elasticsearch"
        args = [
          "-Ediscovery.type=single-node",
          "-Enetwork.host=127.0.0.1",
          "-Ehttp.port=9200",
          "-Expack.security.enabled=false",
        ]
        ulimit {
          memlock = "-1:-1"
          nofile  = "65536:65536"
        }
      }

      env {
        ES_JAVA_OPTS = "-Xms2g -Xmx2g"
      }

      resources {
        cpu    = 1000
        memory = 3072
      }
    }

    task "redpanda" {
      driver = "docker"

      volume_mount {
        volume      = "redpanda-data"
        destination = "/var/lib/redpanda/data"
        read_only   = false
      }

      config {
        image        = "redpandadata/redpanda:v24.3.6"
        network_mode = "host"
        args = [
          "redpanda", "start",
          "--kafka-addr", "internal://127.0.0.1:9092",
          "--advertise-kafka-addr", "internal://127.0.0.1:9092",
          "--pandaproxy-addr", "internal://127.0.0.1:8082",
          "--advertise-pandaproxy-addr", "internal://127.0.0.1:8082",
          "--schema-registry-addr", "internal://127.0.0.1:8081",
          "--rpc-addr", "127.0.0.1:33145",
          "--advertise-rpc-addr", "127.0.0.1:33145",
          "--mode", "dev-container",
          "--smp", "1",
          "--memory", "1G",
        ]
      }

      resources {
        cpu    = 1000
        memory = 1536
      }
    }

    # ---- OPTIONAL: object storage ----------------------------------------
    # Every Huly service points STORAGE_CONFIG at 127.0.0.1:9500, but nothing
    # in this job listens there. If MinIO already runs on auraplex01 (another
    # job), leave this commented out. If not, uncomment it; two listeners on
    # 9500 would conflict. Needs a host volume "huly-minio-data" (volume block
    # above) and the s3_* keys in the Nomad variable.
    #
    # task "minio" {
    #   driver = "docker"
    #   volume_mount {
    #     volume      = "minio-data"
    #     destination = "/data"
    #   }
    #   config {
    #     image        = "minio/minio:RELEASE.2025-04-22T22-12-26Z"
    #     network_mode = "host"
    #     args         = ["server", "/data", "--address", "127.0.0.1:9500", "--console-address", "127.0.0.1:9501"]
    #   }
    #   template {
    #     destination = "secrets/env"
    #     env         = true
    #     data        = <<EOT
    # {{ with nomadVar "nomad/jobs/huly" }}MINIO_ROOT_USER={{ .s3_access_key }}
    # MINIO_ROOT_PASSWORD={{ .s3_secret_key }}{{ end }}
    # EOT
    #   }
    #   resources {
    #     cpu    = 300
    #     memory = 512
    #   }
    # }
    # The "huly" bucket must exist (create it once with mc or the console).

    task "kvs" {
      driver = "docker"

      config {
        image        = "hardcoreeng/hulykvs:v0.7.426"
        network_mode = "host"
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
HULY_BIND_HOST=127.0.0.1
HULY_BIND_PORT=8094
HULY_TOKEN_SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
{{ with nomadVar "nomad/jobs/huly" -}}
HULY_DB_CONNECTION=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly?sslmode=disable
{{- end }}
EOT
      }

      resources {
        cpu    = 300
        memory = 384
      }
    }

    task "redis" {
      driver = "docker"

      config {
        image        = "redis:7-alpine"
        network_mode = "host"
        args         = ["redis-server", "--bind", "127.0.0.1", "--port", "6380", "--maxmemory", "256mb", "--maxmemory-policy", "allkeys-lru"]
      }

      resources {
        cpu    = 200
        memory = 320
      }
    }

    task "hulypulse" {
      driver = "docker"

      config {
        image        = "hardcoreeng/service_hulypulse:0.1.29"
        network_mode = "host"
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
HULY_BIND_HOST=127.0.0.1
HULY_BIND_PORT=3737
HULY_REDIS_URLS=redis://127.0.0.1:6380
HULY_TOKEN_SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
EOT
      }

      resources {
        cpu    = 300
        memory = 384
      }
    }

    task "rekoni" {
      driver = "docker"

      config {
        image        = "hardcoreeng/rekoni-service:v0.7.426"
        network_mode = "host"
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
PORT=4004
SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
EOT
      }

      resources {
        cpu    = 300
        memory = 512
      }
    }
  }

  # ================== AURAPLEX SERVICES (built by CI) ==================

  group "app" {
    count = 1

    network {
      mode = "host"
    }

    # Host networking pins the ports, so the old allocation stops before the new
    # one starts. The new one must pass the Consul checks below; a failed rollout
    # reverts to the last healthy version (its images stay in Harbor).
    update {
      max_parallel      = 1
      health_check      = "checks"
      min_healthy_time  = "30s"
      healthy_deadline  = "10m"
      progress_deadline = "15m"
      auto_revert       = true
    }

    # Keeps /alloc/data (the WhatsApp inbox) across deploys.
    ephemeral_disk {
      sticky  = true
      migrate = true
    }

    # The data group may still be starting (first deploy), so the services
    # retry for a while before giving up.
    restart {
      attempts = 10
      interval = "10m"
      delay    = "15s"
      mode     = "delay"
    }

    task "stats" {
      driver = "docker"

      config {
        image        = "${var.registry}/stats:${var.image_tag}"
        network_mode = "host"
        auth {
          username = var.harbor_username
          password = var.harbor_password
        }
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
PORT=4900
SERVER_SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
EOT
      }

      resources {
        cpu    = 200
        memory = 256
      }
    }

    task "account" {
      driver = "docker"

      config {
        image        = "${var.registry}/account:${var.image_tag}"
        network_mode = "host"
        auth {
          username = var.harbor_username
          password = var.harbor_password
        }
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
SERVER_PORT=3100
ACCOUNT_PORT=3100
SERVER_SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
{{ with nomadVar "nomad/jobs/huly" -}}
DB_URL=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly
ACCOUNTS_DB_URL=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly
STORAGE_CONFIG=s3|http://127.0.0.1:9500?accessKey={{ .s3_access_key }}&secretKey={{ .s3_secret_key }}&region={{ .s3_region }}&rootBucket=huly
{{- end }}
QUEUE_CONFIG=127.0.0.1:9092
ACCOUNTS_URL=http://127.0.0.1:3100
ACCOUNTS_URL_INTERNAL=http://127.0.0.1:3100
FRONT_URL=https://huly.auraplex.info
TRANSACTOR_URL=ws://127.0.0.1:3333;wss://huly.auraplex.info/_transactor
STATS_URL=http://127.0.0.1:4900
KVS_URL=http://127.0.0.1:8094
MODEL_ENABLED=*
REGION_INFO=|Primary
EOT
        # Email (Resend) is not wired here: it needs Huly's mail service and
        # the MAIL_URL variable for your Huly version. Add once confirmed.
      }

      resources {
        cpu    = 500
        memory = 768
      }
    }

    task "transactor" {
      driver = "docker"

      config {
        image        = "${var.registry}/server:${var.image_tag}"
        network_mode = "host"
        auth {
          username = var.harbor_username
          password = var.harbor_password
        }
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
SERVER_PORT=3333
SERVER_SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
SERVER_CURSOR_MAXTIMEMS=30000
ENABLE_COMPRESSION=true
{{ with nomadVar "nomad/jobs/huly" -}}
DB_URL=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly
STORAGE_CONFIG=s3|http://127.0.0.1:9500?accessKey={{ .s3_access_key }}&secretKey={{ .s3_secret_key }}&region={{ .s3_region }}&rootBucket=huly
{{- end }}
QUEUE_CONFIG=127.0.0.1:9092
ACCOUNTS_URL=http://127.0.0.1:3100
FULLTEXT_URL=http://127.0.0.1:4700
STATS_URL=http://127.0.0.1:4900
REKONI_URL=http://127.0.0.1:4004
KVS_URL=http://127.0.0.1:8094
FRONT_URL=https://huly.auraplex.info
UPLOAD_URL=/files
MODEL_ENABLED=*
REGION=
EOT
      }

      resources {
        cpu    = 500
        memory = 1024
      }
    }

    task "workspace" {
      driver = "docker"

      config {
        image        = "${var.registry}/workspace:${var.image_tag}"
        network_mode = "host"
        auth {
          username = var.harbor_username
          password = var.harbor_password
        }
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
SERVER_SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
{{ with nomadVar "nomad/jobs/huly" -}}
DB_URL=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly
ACCOUNTS_DB_URL=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly
STORAGE_CONFIG=s3|http://127.0.0.1:9500?accessKey={{ .s3_access_key }}&secretKey={{ .s3_secret_key }}&region={{ .s3_region }}&rootBucket=huly
{{- end }}
QUEUE_CONFIG=127.0.0.1:9092
ACCOUNTS_URL=http://127.0.0.1:3100
TRANSACTOR_URL=ws://127.0.0.1:3333;wss://huly.auraplex.info/_transactor
STATS_URL=http://127.0.0.1:4900
KVS_URL=http://127.0.0.1:8094
MODEL_ENABLED=*
REGION=
EOT
      }

      resources {
        cpu    = 500
        memory = 768
      }
    }

    task "fulltext" {
      driver = "docker"

      config {
        image        = "${var.registry}/fulltext:${var.image_tag}"
        network_mode = "host"
        auth {
          username = var.harbor_username
          password = var.harbor_password
        }
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
PORT=4700
SERVER_SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
{{ with nomadVar "nomad/jobs/huly" -}}
DB_URL=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly
FULLTEXT_DB_URL=http://127.0.0.1:9200
STORAGE_CONFIG=s3|http://127.0.0.1:9500?accessKey={{ .s3_access_key }}&secretKey={{ .s3_secret_key }}&region={{ .s3_region }}&rootBucket=huly
{{- end }}
QUEUE_CONFIG=127.0.0.1:9092
ELASTIC_URL=http://127.0.0.1:9200
ELASTIC_INDEX_NAME=huly_storage_index
ACCOUNTS_URL=http://127.0.0.1:3100
STATS_URL=http://127.0.0.1:4900
REKONI_URL=http://127.0.0.1:4004
EOT
      }

      resources {
        cpu    = 500
        memory = 768
      }
    }

    task "collaborator" {
      driver = "docker"

      config {
        image        = "${var.registry}/collaborator:${var.image_tag}"
        network_mode = "host"
        auth {
          username = var.harbor_username
          password = var.harbor_password
        }
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
COLLABORATOR_PORT=3078
SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
{{ with nomadVar "nomad/jobs/huly" -}}
DB_URL=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly
STORAGE_CONFIG=s3|http://127.0.0.1:9500?accessKey={{ .s3_access_key }}&secretKey={{ .s3_secret_key }}&region={{ .s3_region }}&rootBucket=huly
{{- end }}
ACCOUNTS_URL=http://127.0.0.1:3100
STATS_URL=http://127.0.0.1:4900
EOT
      }

      resources {
        cpu    = 300
        memory = 512
      }
    }

    task "front" {
      driver = "docker"

      config {
        image        = "${var.registry}/front:${var.image_tag}"
        network_mode = "host"
        auth {
          username = var.harbor_username
          password = var.harbor_password
        }
      }

      # Release name shown next to the version (CI builds the front with release.txt empty).
      env {
        RELEASE = var.image_tag
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
SERVER_PORT=8087
SERVER_SECRET={{ with nomadVar "nomad/jobs/huly" }}{{ .secret }}{{ end }}
{{ with nomadVar "nomad/jobs/huly" -}}
DB_URL=postgresql://huly:{{ .postgres_password }}@127.0.0.1:5433/huly
STORAGE_CONFIG=s3|http://127.0.0.1:9500?accessKey={{ .s3_access_key }}&secretKey={{ .s3_secret_key }}&region={{ .s3_region }}&rootBucket=huly
{{- end }}
ACCOUNTS_URL=https://huly.auraplex.info/_accounts
REKONI_URL=https://huly.auraplex.info/_rekoni
STATS_URL=https://huly.auraplex.info/_stats
COLLABORATOR_URL=wss://huly.auraplex.info/_collaborator
PRESENCE_URL=wss://huly.auraplex.info/_hulypulse
KVS_URL=https://huly.auraplex.info/_kvs
UPLOAD_URL=/files
ELASTIC_URL=http://127.0.0.1:9200
TITLE=Auraplex
DEFAULT_LANGUAGE=en
LAST_NAME_FIRST=true
MODEL_ENABLED=*
CALENDAR_URL=
GMAIL_URL=
TELEGRAM_URL=
WHATSAPP_URL=https://huly.auraplex.info/_whatsapp
EOT
      }

      resources {
        cpu    = 300
        memory = 512
      }
    }

    # ================== WHATSAPP (native Huly service, WAHA provider) ==================
    # The front calls it at WHATSAPP_URL (see the front task); it talks to WAHA
    # on loopback and WAHA posts webhooks back to it.
    #
    # Reuses existing keys in Nomad variable "nomad/jobs/huly":
    #   secret             Huly shared secret
    #   waha_api_key       must equal api_key in nomad/jobs/waha
    #   waha_hook_secret   must equal hook_secret in nomad/jobs/waha (HMAC)
    #
    # Reverse proxy: route https://huly.auraplex.info/_whatsapp/* to
    # 127.0.0.1:8098, same pattern (prefix stripped) as /_accounts etc.

    task "whatsapp" {
      driver = "docker"

      config {
        image        = "${var.registry}/whatsapp:${var.image_tag}"
        network_mode = "host"
        auth {
          username = var.harbor_username
          password = var.harbor_password
        }
      }

      # WAHA's published port is bound to this node's IP, not loopback.
      env {
        WHATSAPP_WAHA_URL             = "http://${attr.unique.network.ip-address}:3200"
        WHATSAPP_WAHA_ALLOWED_ORIGINS = "http://${attr.unique.network.ip-address}:3200"
      }

      template {
        destination = "secrets/env"
        env         = true
        data        = <<EOT
PORT=8098
WHATSAPP_PROVIDER=waha
ACCOUNTS_URL=http://127.0.0.1:3100
STATS_URL=http://127.0.0.1:4900
QUEUE_CONFIG=127.0.0.1:9092
REGION=
WHATSAPP_PUBLIC_URL=https://huly.auraplex.info/_whatsapp
WHATSAPP_ALLOWED_ORIGINS=https://huly.auraplex.info
# WAHA runs on the docker bridge, so its 127.0.0.1 is itself. 172.17.0.1 is
# the host as seen from a bridge container (verify: ip -4 addr show docker0).
WHATSAPP_WAHA_WEBHOOK_URL=http://172.17.0.1:8098/webhook/waha
WHATSAPP_INBOX_DIR=/alloc/data/whatsapp-inbox
{{ with nomadVar "nomad/jobs/huly" -}}
SECRET={{ .secret }}
WHATSAPP_WAHA_API_KEY={{ .waha_api_key }}
WHATSAPP_WAHA_WEBHOOK_SECRET={{ .waha_hook_secret }}
{{- end }}
EOT
      }

      resources {
        cpu    = 300
        memory = 384
      }
    }

    # ================== SERVICES / HEALTH ==================
    # The rollout waits for these checks before it counts as healthy.

    service {
      name     = "huly-front"
      provider = "consul"
      port     = "8087"
      check {
        type     = "tcp"
        port     = "8087"
        interval = "10s"
        timeout  = "3s"
      }
    }

    service {
      name     = "huly-account"
      provider = "consul"
      port     = "3100"
      check {
        type     = "tcp"
        port     = "3100"
        interval = "15s"
        timeout  = "3s"
      }
    }

    service {
      name     = "huly-transactor"
      provider = "consul"
      port     = "3333"
      check {
        type     = "tcp"
        port     = "3333"
        interval = "15s"
        timeout  = "3s"
      }
    }

    service {
      name     = "huly-whatsapp"
      provider = "consul"
      port     = "8098"
      check {
        type     = "tcp"
        port     = "8098"
        interval = "15s"
        timeout  = "3s"
      }
    }
  }
}
