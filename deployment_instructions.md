# Deployment Instructions - Gemini Live eKYC Verification App

This document details how to deploy the eKYC Verification web application for local testing as well as production deployment on **Google Cloud Run** using **Terraform**.

---

## 1. Local Deployment for Testing

### Prerequisites
*   Install the [Google Cloud CLI](https://cloud.google.com/sdk/docs/install) and [Python 3.11+](https://www.python.org/downloads/).
*   Ensure you are logged in and have set your default project where Vertex AI is enabled:
    ```bash
    gcloud auth login
    gcloud config set project YOUR_GCP_PROJECT_ID
    ```
*   Authenticate your local **Application Default Credentials (ADC)**:
    ```bash
    gcloud auth application-default login
    ```

### Run the Application
1.  Create and activate a virtual environment, then install requirements:
    ```bash
    python3 -m venv kyc_env
    source kyc_env/bin/activate
    pip install -r requirements.txt
    ```
2.  Launch the backend:
    ```bash
    python3 server.py
    ```
    *The HTTP server will start running on `http://localhost:8000`.*

3.  **Remote Cloudtop Port Forwarding (If Applicable)**:
    If you are running the server on a remote Cloudtop VM, open a terminal on your local physical machine and forward the port:
    ```bash
    ssh -L 8000:localhost:8000 YOUR_CLOUDTOP_HOSTNAME
    ```
4.  Open your web browser to `http://localhost:8000`, enter your Name, Project ID (`YOUR_GCP_PROJECT_ID`), and click **Connect**!

---

## 2. Production Deployment on Google Cloud Run

To deploy to Cloud Run, the application is containerized using the provided `Dockerfile` and deployed as a Serverless service. Uvicorn dynamically binds to the `PORT` environment variable assigned by Cloud Run.

### Step 2a: Deploy Using GCloud CLI (Quick Start)
To build and deploy directly in a single step using Google Cloud Build:
```bash
gcloud run deploy ekyc-live-agent \
    --source . \
    --region us-central1 \
    --allow-unauthenticated \
    --project YOUR_GCP_PROJECT_ID
```

---

### Step 2b: Deploy Using Terraform (Production Infrastructure-as-Code)

Below is the complete set of Terraform scripts to provision a secure, production-ready Cloud Run service, including enabling required Google APIs, creating an Artifact Registry, building the image, and granting Vertex AI permissions.

Create a dedicated `terraform/` folder and place the following files inside it:

#### [NEW] terraform/variables.tf
```hcl
variable "project_id" {
  type        = string
  description = "The GCP Project ID to deploy resources into"
  default     = "YOUR_GCP_PROJECT_ID"
}

variable "region" {
  type        = string
  description = "The region to deploy Cloud Run and Artifact Registry"
  default     = "us-central1"
}

variable "service_name" {
  type        = string
  description = "The name of the Cloud Run service"
  default     = "ekyc-live-agent"
}
```

#### [NEW] terraform/main.tf
```hcl
terraform {
  required_version = ">= 1.3.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 4.50.0"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# 1. Enable required Google Cloud APIs
resource "google_project_service" "services" {
  for_each = toset([
    "run.googleapis.com",
    "aiplatform.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com"
  ])
  project            = var.project_id
  service            = each.key
  disable_on_destroy = false
}

# 2. Create Artifact Registry Repository for Docker Image
resource "google_artifact_registry_repository" "repo" {
  depends_on    = [google_project_service.services]
  location      = var.region
  repository_id = "ekyc-apps"
  description   = "Docker repository for eKYC Gemini Live app"
  format        = "DOCKER"
}

# 3. Create dedicated Service Account for the Cloud Run app
resource "google_service_account" "run_sa" {
  account_id   = "ekyc-live-run-sa"
  display_name = "eKYC Cloud Run Service Account"
}

# 4. Grant Service Account access to call Vertex AI (Gemini Live)
resource "google_project_iam_member" "vertex_user" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.run_sa.email}"
}

# 5. Build and Push Docker Image via Cloud Build (triggers when source code changes)
resource "null_resource" "build_image" {
  depends_on = [google_artifact_registry_repository.repo]
  
  triggers = {
    dockerfile_sha = filesha256("../Dockerfile")
    server_sha     = filesha256("../server.py")
  }

  provisioner "local-exec" {
    command = <<EOT
      gcloud builds submit --tag ${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}/${var.service_name}:latest .. --project ${var.project_id}
    EOT
  }
}

# 6. Deploy Cloud Run Service
resource "google_cloud_run_v2_service" "ekyc_service" {
  name       = var.service_name
  location   = var.region
  depends_on = [null_resource.build_image, google_project_iam_member.vertex_user]

  template {
    service_account = google_service_account.run_sa.email
    
    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}/${var.service_name}:latest"
      
      ports {
        container_port = 8080
      }

      resources {
        limits = {
          memory = "512Mi"
          cpu    = "1"
        }
      }
    }
  }
}

# 7. Make Cloud Run Service Publicly Accessible (Unauthenticated)
resource "google_cloud_run_v2_service_iam_member" "public_access" {
  name     = google_cloud_run_v2_service.ekyc_service.name
  location = google_cloud_run_v2_service.ekyc_service.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}
```

#### [NEW] terraform/outputs.tf
```hcl
output "service_url" {
  value       = google_cloud_run_v2_service.ekyc_service.uri
  description = "The public URL of the deployed eKYC Webapp service"
}
```

---

### How to Deploy the Terraform Infrastructure
1.  Navigate to the `terraform` directory:
    ```bash
    cd terraform/
    ```
2.  Initialize the Terraform state and providers:
    ```bash
    terraform init
    ```
3.  Plan the execution to verify all resource updates:
    ```bash
    terraform plan
    ```
4.  Apply the deployment to Google Cloud:
    ```bash
    terraform apply -auto-approve
    ```
5.  Once completed, Terraform will output your secure, live public HTTPS web link in your terminal:
    ```
    service_url = https://ekyc-live-agent-xxxxx-uc.a.run.app
    ```
    Open this link in any browser to test the production-ready web application globally!
