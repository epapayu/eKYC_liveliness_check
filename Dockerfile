# Use official Python slim runtime as base
FROM python:3.11-slim

# Set working directory
WORKDIR /app

# Copy requirements and install
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY server.py .
COPY frontend/ ./frontend/

# Expose dynamic port (default to 8080 for Cloud Run)
ENV PORT=8080
EXPOSE 8080

# Command to run the application
CMD ["python", "server.py"]
