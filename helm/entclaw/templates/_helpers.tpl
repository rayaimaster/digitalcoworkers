{{- define "entclaw.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "entclaw.fullname" -}}
{{- printf "%s-%s" .Release.Name (include "entclaw.name" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "entclaw.labels" -}}
app.kubernetes.io/name: {{ include "entclaw.name" . }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version | replace "+" "_" }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

