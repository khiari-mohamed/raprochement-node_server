"""
Test script to check available AI models and API keys
"""
import os
from dotenv import load_dotenv

load_dotenv()

print("=" * 60)
print("AI MODELS TEST")
print("=" * 60)

# Check API keys
gemini_key = os.getenv('GEMINI_API_KEY')
claude_key = os.getenv('ANTHROPIC_API_KEY')

print(f"\n✓ Gemini API Key: {'Present' if gemini_key else 'MISSING'}")
print(f"✓ Claude API Key: {'Present' if claude_key else 'MISSING'}")

# Test Gemini
print("\n" + "=" * 60)
print("TESTING GEMINI")
print("=" * 60)
try:
    import google.generativeai as genai
    print("✓ google.generativeai imported successfully")
    
    if gemini_key:
        genai.configure(api_key=gemini_key)
        print("✓ Gemini configured with API key")
        
        # List available models
        print("\nAvailable Gemini models:")
        for model in genai.list_models():
            if 'generateContent' in model.supported_generation_methods:
                print(f"  - {model.name}")
        
        # Test with gemini-2.5-flash
        print("\nTesting gemini-2.5-flash...")
        model = genai.GenerativeModel('gemini-2.5-flash')
        response = model.generate_content("Say 'Hello'")
        print(f"✓ Response: {response.text}")
        
except Exception as e:
    print(f"✗ Gemini error: {e}")
    import traceback
    traceback.print_exc()

# Test Claude
print("\n" + "=" * 60)
print("TESTING CLAUDE")
print("=" * 60)
try:
    import anthropic
    print("✓ anthropic imported successfully")
    
    if claude_key:
        client = anthropic.Anthropic(api_key=claude_key)
        print("✓ Claude client created")
        
        # Test with claude-3-haiku
        print("\nTesting claude-3-haiku-20240307...")
        response = client.messages.create(
            model='claude-3-haiku-20240307',
            max_tokens=10,
            messages=[{'role': 'user', 'content': "Say 'Hello'"}]
        )
        print(f"✓ Response: {response.content[0].text}")
        
except Exception as e:
    print(f"✗ Claude error: {e}")
    import traceback
    traceback.print_exc()

print("\n" + "=" * 60)
print("TEST COMPLETE")
print("=" * 60)
