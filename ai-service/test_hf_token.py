"""Test Hugging Face token for DeepSeek V3.2 access"""
import os
import requests

# Check if HF_TOKEN exists
hf_token = os.environ.get("HF_TOKEN")

if not hf_token:
    print("✗ HF_TOKEN not found in environment")
    print("Get free token at: https://huggingface.co/settings/tokens")
    exit(1)

print(f"Testing HF_TOKEN: {hf_token[:10]}...")

try:
    response = requests.post(
        "https://router.huggingface.co/v1/chat/completions",
        headers={
            "Authorization": f"Bearer {hf_token}",
            "Content-Type": "application/json"
        },
        json={
            "model": "deepseek-ai/DeepSeek-V3.2:novita",
            "messages": [{"role": "user", "content": "test"}],
            "max_tokens": 5
        },
        timeout=30
    )
    
    if response.status_code == 200:
        print("✓ HF_TOKEN is VALID")
        print(f"✓ DeepSeek V3.2 accessible for FREE")
        print(f"✓ Response: {response.json()['choices'][0]['message']}")
    else:
        print(f"✗ Status {response.status_code}")
        print(f"✗ Response: {response.text}")
        
except Exception as e:
    print(f"✗ Error: {e}")
