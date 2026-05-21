output "service_url" {
  value       = google_cloud_run_v2_service.ekyc_service.uri
  description = "The public URL of the deployed eKYC Webapp service"
}
