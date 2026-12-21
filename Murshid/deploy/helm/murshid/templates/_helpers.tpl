{{/* Names */}}
{{- define "murshid.fullname" -}}
{{- if contains .Chart.Name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "murshid.metaLabels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: murshid
{{- end -}}

{{- define "murshid.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{ include "murshid.metaLabels" . }}
{{- end -}}

{{/* Selector labels for one component: include "murshid.selector" (list . "web") */}}
{{- define "murshid.selector" -}}
{{- $root := index . 0 -}}
app.kubernetes.io/name: {{ $root.Chart.Name }}
app.kubernetes.io/instance: {{ $root.Release.Name }}
app.kubernetes.io/component: {{ index . 1 }}
{{- end -}}

{{/* Every label of one component's objects and pods: include "murshid.componentLabels" (list . "web") */}}
{{- define "murshid.componentLabels" -}}
{{ include "murshid.selector" . }}
{{ include "murshid.metaLabels" (index . 0) }}
{{- end -}}

{{- define "murshid.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "murshid.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "murshid.image" -}}
{{- printf "%s:%s" .Values.image.repository (default .Chart.AppVersion .Values.image.tag) -}}
{{- end -}}

{{/* The public host name: ingress.host, or the host of config.APP_URL. */}}
{{- define "murshid.host" -}}
{{- default (urlParse (toString .Values.config.APP_URL)).hostname .Values.ingress.host -}}
{{- end -}}

{{- define "murshid.secretName" -}}
{{- required "existingSecret is required: a Secret with Murshid's credentials (docs/ops/INSTALL.md)" .Values.existingSecret -}}
{{- end -}}

{{/* Checks that run on every render. */}}
{{- define "murshid.validate" -}}
{{- $url := required "config.APP_URL is required: the https:// address people use" .Values.config.APP_URL -}}
{{- if not (hasPrefix "https://" (toString $url)) -}}
{{- fail "config.APP_URL must start with https:// (sessions use secure cookies)" -}}
{{- end -}}
{{- if and (eq (toString .Values.config.STORAGE_DRIVER) "fs") (not .Values.persistence.enabled) -}}
{{- fail "config.STORAGE_DRIVER=fs needs persistence.enabled (a ReadWriteMany volume shared by every pod)" -}}
{{- end -}}
{{- if and (eq (toString .Values.config.STORAGE_DRIVER) "s3") (not .Values.config.S3_ENDPOINT) -}}
{{- fail "config.STORAGE_DRIVER=s3 needs config.S3_ENDPOINT" -}}
{{- end -}}
{{- with .Values.provision.tenant -}}
{{- if and .slug (not (and .nameAr .nameEn .adminEmail .adminName)) -}}
{{- fail "provision.tenant.slug needs nameAr, nameEn, adminEmail and adminName" -}}
{{- end -}}
{{- end -}}
{{- if and .Values.bootstrap.enabled (not .Values.bootstrap.adminSecret) -}}
{{- fail "bootstrap.enabled needs bootstrap.adminSecret (a Secret with DATABASE_ADMIN_URL)" -}}
{{- end -}}
{{- end -}}

{{/* A secret key as an environment variable: include "murshid.secretEnv" (list $ "KEY" optional) */}}
{{- define "murshid.secretEnv" -}}
{{- $root := index . 0 -}}
- name: {{ index . 1 }}
  valueFrom:
    secretKeyRef:
      name: {{ include "murshid.secretName" $root }}
      key: {{ index . 1 }}
      {{- if index . 2 }}
      optional: true
      {{- end }}
{{- end -}}

{{/*
Environment for a Murshid container. Second argument: "app" (web and worker: every credential but
the owner's), "migrate" (the owner connection only), "provision" (the three database roles, Redis,
the auth secret and the first passwords) or "bootstrap" (owner, app and platform URLs to create
the roles, plus the superuser connection).
*/}}
{{- define "murshid.env" -}}
{{- $root := index . 0 -}}
{{- $kind := index . 1 -}}
- name: NODE_ENV
  value: production
{{- range $key, $value := $root.Values.config }}
{{- if ne (toString $value) "" }}
- name: {{ $key }}
  value: {{ toString $value | quote }}
{{- end }}
{{- end }}
{{- if and $root.Values.pdf.enabled (eq $kind "app") }}
- name: PDF_CHROMIUM_PATH
  value: /usr/local/bin/murshid-chromium
{{- end }}
{{- if $root.Values.trustedCa.configMap }}
- name: NODE_EXTRA_CA_CERTS
  value: {{ printf "/etc/murshid/ca/%s" $root.Values.trustedCa.key | quote }}
{{- end }}
{{- if eq $kind "app" }}
{{- range list "DATABASE_URL" "DATABASE_PLATFORM_URL" "REDIS_URL" "BETTER_AUTH_SECRET" }}
{{ include "murshid.secretEnv" (list $root . false) }}
{{- end }}
{{- range list "SECRETS_KEYRING" "S3_ACCESS_KEY_ID" "S3_SECRET_ACCESS_KEY" "SMTP_USER" "SMTP_PASSWORD" "ANTHROPIC_API_KEY" "OPENAI_COMPAT_API_KEY" "EMBEDDINGS_API_KEY" }}
{{ include "murshid.secretEnv" (list $root . true) }}
{{- end }}
{{- else if eq $kind "migrate" }}
{{ include "murshid.secretEnv" (list $root "DATABASE_OWNER_URL" false) }}
{{- else if eq $kind "provision" }}
{{- range list "DATABASE_OWNER_URL" "DATABASE_URL" "DATABASE_PLATFORM_URL" "REDIS_URL" "BETTER_AUTH_SECRET" }}
{{ include "murshid.secretEnv" (list $root . false) }}
{{- end }}
{{- with $root.Values.provision.passwordSecret }}
{{- range list "PROVISION_ADMIN_PASSWORD" "PROVISION_PLATFORM_ADMIN_PASSWORD" }}
- name: {{ . }}
  valueFrom:
    secretKeyRef:
      name: {{ $root.Values.provision.passwordSecret }}
      key: {{ . }}
      optional: true
{{- end }}
{{- end }}
{{- else if eq $kind "bootstrap" }}
{{- range list "DATABASE_OWNER_URL" "DATABASE_URL" "DATABASE_PLATFORM_URL" }}
{{ include "murshid.secretEnv" (list $root . false) }}
{{- end }}
- name: DATABASE_ADMIN_URL
  valueFrom:
    secretKeyRef:
      name: {{ $root.Values.bootstrap.adminSecret }}
      key: DATABASE_ADMIN_URL
{{- end }}
{{- with $root.Values.extraEnv }}
{{ toYaml . }}
{{- end }}
{{- end -}}

{{/* Volumes every Murshid pod mounts: a writable /tmp and the organization's CAs. */}}
{{- define "murshid.commonVolumes" -}}
- name: tmp
  emptyDir:
    sizeLimit: 1Gi
{{- if .Values.trustedCa.configMap }}
- name: trusted-ca
  configMap:
    name: {{ .Values.trustedCa.configMap }}
{{- end }}
{{- end -}}

{{- define "murshid.commonMounts" -}}
- name: tmp
  mountPath: /tmp
{{- if .Values.trustedCa.configMap }}
- name: trusted-ca
  mountPath: /etc/murshid/ca
  readOnly: true
{{- end }}
{{- end -}}

{{/* Volumes for the processes that read and write files and PDFs: web and worker. */}}
{{- define "murshid.appVolumes" -}}
{{ include "murshid.commonVolumes" . }}
{{- if .Values.pdf.enabled }}
- name: shm
  emptyDir:
    medium: Memory
    sizeLimit: {{ .Values.pdf.shmSizeLimit }}
{{- end }}
{{- if .Values.persistence.enabled }}
- name: data
  persistentVolumeClaim:
    claimName: {{ default (printf "%s-data" (include "murshid.fullname" .)) .Values.persistence.existingClaim }}
{{- end }}
{{- end -}}

{{- define "murshid.appMounts" -}}
{{ include "murshid.commonMounts" . }}
{{- if .Values.pdf.enabled }}
- name: shm
  mountPath: /dev/shm
{{- end }}
{{- if .Values.persistence.enabled }}
- name: data
  mountPath: /app/.data
{{- end }}
{{- end -}}
