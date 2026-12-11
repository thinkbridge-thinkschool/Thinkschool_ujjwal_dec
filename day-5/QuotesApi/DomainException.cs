// DomainException.cs
public class DomainException(string field, string message) : Exception(message)
{
    public string Field { get; } = field;
}
